import './style.css';
import { icons } from './icons';

type CompareMode = 'side-by-side' | 'slider';
type SliderDirection = 'horizontal' | 'vertical';
type PhotoSlot = 'before' | 'after';

interface AlignmentState {
  zoom: number;
  panX: number;
  panY: number;
}

interface PhotoState {
  file: File | null;
  url: string | null;
  error: string | null;
  loading: boolean;
  alignment: AlignmentState;
}

interface AppState {
  before: PhotoState;
  after: PhotoState;
  mode: CompareMode;
  sliderDirection: SliderDirection;
  sliderValue: number;
  isAligning: boolean;
  activeAlignmentSlot: PhotoSlot;
  overlayOpacity: number;
}

const STORAGE_KEYS = {
  mode: 'piff.mode',
  sliderDirection: 'piff.sliderDirection',
} as const;

const DEFAULT_ALIGNMENT: AlignmentState = {
  zoom: 1,
  panX: 0,
  panY: 0,
};

const ALIGNMENT_TOLERANCE = 0.001;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.01;
const DEFAULT_OVERLAY_OPACITY = 0.55;
const MIN_OVERLAY_OPACITY = 0.15;
const MAX_OVERLAY_OPACITY = 0.85;
const OVERLAY_OPACITY_STEP = 0.05;

const appElement = document.querySelector<HTMLDivElement>('#app');

if (!appElement) {
  throw new Error('App root not found');
}

const app: HTMLDivElement = appElement;

const state: AppState = {
  before: createEmptyPhotoState(),
  after: createEmptyPhotoState(),
  mode: readStoredMode(),
  sliderDirection: readStoredSliderDirection(),
  sliderValue: 0.5,
  isAligning: false,
  activeAlignmentSlot: 'before',
  overlayOpacity: DEFAULT_OVERLAY_OPACITY,
};

const selectionTokens: Record<PhotoSlot, number> = {
  before: 0,
  after: 0,
};

let sideBySideObserver: ResizeObserver | null = null;
let contentCropObserver: ResizeObserver | null = null;
let activePointerId: number | null = null;
let pointerStart: { x: number; y: number; time: number } | null = null;
let lastTap: { x: number; y: number; time: number } | null = null;
let alignmentPointer: { id: number; x: number; y: number } | null = null;

render();

window.addEventListener('beforeunload', () => {
  revokeSlotUrl('before');
  revokeSlotUrl('after');
});

function createEmptyPhotoState(): PhotoState {
  return {
    file: null,
    url: null,
    error: null,
    loading: false,
    alignment: createDefaultAlignment(),
  };
}

function createDefaultAlignment(): AlignmentState {
  return { ...DEFAULT_ALIGNMENT };
}

function readStoredMode(): CompareMode {
  const value = safeStorageGet(STORAGE_KEYS.mode);
  return value === 'slider' || value === 'side-by-side' ? value : 'side-by-side';
}

function readStoredSliderDirection(): SliderDirection {
  const value = safeStorageGet(STORAGE_KEYS.sliderDirection);
  return value === 'vertical' || value === 'horizontal' ? value : 'horizontal';
}

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors; the app still works without preference persistence.
  }
}

function isPhotoReady(slot: PhotoSlot): boolean {
  const photo = state[slot];
  return Boolean(photo.url && !photo.loading && !photo.error);
}

function areBothPhotosReady(): boolean {
  return isPhotoReady('before') && isPhotoReady('after');
}

function render(): void {
  sideBySideObserver?.disconnect();
  sideBySideObserver = null;
  contentCropObserver?.disconnect();
  contentCropObserver = null;
  activePointerId = null;
  alignmentPointer = null;

  const photosReady = areBothPhotosReady();
  const shell = el('div', `appShell ${state.isAligning ? 'isAligning' : ''}`);
  const main = el('main', photosReady ? 'mainArea comparisonArea' : 'mainArea selectionArea');

  if (photosReady) {
    main.append(state.isAligning ? renderAlignmentEditor() : renderComparison());
    shell.append(main, state.isAligning ? renderAlignmentPanel() : renderToolbar());
  } else {
    main.append(renderSelectionView());
    shell.append(main);
  }

  app.replaceChildren(shell);

  if (photosReady && state.isAligning) {
    observeContainedCrop('.alignmentEditor', oppositeSlot(state.activeAlignmentSlot));
  }

  if (photosReady && !state.isAligning && state.mode === 'slider') {
    observeContainedCrop('.sliderComparison', 'after');
  }

  if (photosReady && !state.isAligning && state.mode === 'side-by-side') {
    observeSideBySideLayout();
  }
}

function renderSelectionView(): HTMLElement {
  const grid = el('div', 'selectionGrid');
  grid.append(renderSelectionCard('before'), renderSelectionCard('after'));
  return grid;
}

function renderSelectionCard(slot: PhotoSlot): HTMLElement {
  const photo = state[slot];
  const card = el('section', `selectionCard ${photo.url ? 'isSelected' : ''} ${photo.loading ? 'isLoading' : ''} ${photo.error ? 'hasError' : ''}`);
  const title = el('h2', 'selectionTitle', slotLabel(slot));
  const preview = el('div', 'selectionPreview');

  if (photo.url) {
    const image = document.createElement('img');
    image.src = photo.url;
    image.alt = `${slotLabel(slot)} preview`;
    preview.append(image);
  } else {
    preview.innerHTML = icons.photo;
  }

  const button = el('button', 'chooseButton', `${photo.url ? 'Replace' : 'Choose'} ${slotLabel(slot)}`);
  button.type = 'button';

  const input = createFileInput(slot);
  button.addEventListener('click', () => openFileInput(input));

  card.append(title, preview, button, input);

  if (photo.loading) {
    card.append(el('p', 'selectionStatus', 'Loading…'));
  }

  if (photo.error) {
    card.append(el('p', 'selectionError', photo.error));
  }

  return card;
}

function renderComparison(): HTMLElement {
  const stage = el('div', 'comparisonStage');
  if (state.mode === 'side-by-side') {
    stage.append(renderSideBySideComparison());
  } else {
    stage.append(renderSliderComparison());
  }
  return stage;
}

function renderSideBySideComparison(): HTMLElement {
  const comparison = el('div', 'comparison sideBySide');
  comparison.append(renderImagePanel('before'), renderImagePanel('after'));
  return comparison;
}

function renderImagePanel(slot: PhotoSlot): HTMLElement {
  const panel = el('section', `panel ${slot}Panel`);
  const badge = el('span', 'badge', slotLabel(slot));
  const image = document.createElement('img');
  image.className = 'alignedImage';
  image.dataset.alignmentSlot = slot;
  image.src = state[slot].url ?? '';
  image.alt = `${slotLabel(slot)} photo`;
  applyAlignmentStyles(image, state[slot].alignment);
  panel.append(badge, image);
  return panel;
}

function renderSliderComparison(): HTMLElement {
  const comparison = el('div', `comparison sliderComparison ${state.sliderDirection}`);
  comparison.tabIndex = 0;
  comparison.setAttribute('role', 'slider');
  comparison.setAttribute('aria-label', 'Before after comparison slider');
  comparison.setAttribute('aria-valuemin', '0');
  comparison.setAttribute('aria-valuemax', '100');
  updateSliderElementAttributes(comparison);

  const base = el('div', 'baseLayer');
  const afterImage = document.createElement('img');
  afterImage.className = 'baseImage alignedImage';
  afterImage.dataset.alignmentSlot = 'after';
  afterImage.src = state.after.url ?? '';
  afterImage.alt = 'After photo';
  applyAlignmentStyles(afterImage, state.after.alignment);
  base.append(afterImage);

  const afterBadgeLayer = el('div', 'afterBadgeLayer');
  const afterBadge = el('span', 'badge afterBadge', 'After');
  afterBadgeLayer.append(afterBadge);

  const reveal = el('div', 'revealLayer');
  const revealCrop = el('div', 'revealCropLayer');
  const beforeImage = document.createElement('img');
  beforeImage.className = 'revealImage alignedImage';
  beforeImage.dataset.alignmentSlot = 'before';
  beforeImage.src = state.before.url ?? '';
  beforeImage.alt = 'Before photo';
  applyAlignmentStyles(beforeImage, state.before.alignment);
  revealCrop.append(beforeImage);
  const beforeBadge = el('span', 'badge beforeBadge', 'Before');
  reveal.append(revealCrop, beforeBadge);

  const divider = el('div', 'divider');
  const handle = el('div', 'handle');
  handle.innerHTML = icons.treeLine;
  divider.append(handle);

  comparison.append(base, reveal, afterBadgeLayer, divider);
  attachSliderInteractions(comparison);
  return comparison;
}

function renderAlignmentEditor(): HTMLElement {
  const stage = el('div', 'comparisonStage');
  const editor = el('div', 'comparison alignmentEditor');
  const activeSlot = state.activeAlignmentSlot;
  const referenceSlot = oppositeSlot(activeSlot);

  editor.tabIndex = 0;
  editor.setAttribute('aria-label', `Alignment editor. Adjusting ${slotLabel(activeSlot)} photo over ${slotLabel(referenceSlot)} reference.`);

  const referenceLayer = el('div', 'alignmentLayer referenceLayer');
  referenceLayer.append(createAlignmentEditorImage(referenceSlot, `${slotLabel(referenceSlot)} reference photo`));

  const activeLayer = el('div', 'alignmentLayer activeLayer');
  activeLayer.style.opacity = String(state.overlayOpacity);
  activeLayer.append(createAlignmentEditorImage(activeSlot, `${slotLabel(activeSlot)} photo being adjusted`));

  const badges = el('div', 'alignmentBadges');
  badges.append(
    el('span', 'badge alignmentBadge', `Reference: ${slotLabel(referenceSlot)}`),
    el('span', 'badge alignmentBadge', `Adjusting: ${slotLabel(activeSlot)}`),
  );

  editor.append(referenceLayer, activeLayer, badges);
  attachAlignmentInteractions(editor);
  stage.append(editor);
  return stage;
}

function createAlignmentEditorImage(slot: PhotoSlot, alt: string): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'alignedImage';
  image.dataset.alignmentSlot = slot;
  image.src = state[slot].url ?? '';
  image.alt = alt;
  applyAlignmentStyles(image, state[slot].alignment);
  return image;
}

function renderToolbar(): HTMLElement {
  const toolbar = el('nav', 'toolbar');
  toolbar.setAttribute('aria-label', 'Comparison controls');

  const modeSlot = el('div', 'toolbarSlot modeSlot');
  const modeGroup = el('div', 'toolbarGroup segmented');
  modeGroup.append(
    createIconButton({
      label: 'Side-by-side mode',
      icon: icons.sideBySide,
      pressed: state.mode === 'side-by-side',
      onClick: () => setMode('side-by-side'),
    }),
    createIconButton({
      label: 'Slider mode',
      icon: icons.slider,
      pressed: state.mode === 'slider',
      onClick: () => setMode('slider'),
    }),
  );
  modeSlot.append(modeGroup);

  const alignSlot = el('div', 'toolbarSlot alignSlot');
  alignSlot.append(
    createIconButton({
      label: 'Align photos',
      icon: icons.align,
      pressed: hasAnyAlignment(),
      extraClassName: 'alignButton',
      onClick: enterAlignmentEditor,
    }),
  );

  const sliderSlot = el('div', `toolbarSlot sliderControlsSlot ${state.mode === 'slider' ? '' : 'isHidden'}`);
  sliderSlot.setAttribute('aria-hidden', String(state.mode !== 'slider'));
  const sliderControlsDisabled = state.mode !== 'slider';
  const directionGroup = el('div', 'toolbarGroup segmented');
  directionGroup.append(
    createIconButton({
      label: 'Left to right reveal',
      icon: icons.horizontal,
      pressed: state.sliderDirection === 'horizontal',
      disabled: sliderControlsDisabled,
      onClick: () => setSliderDirection('horizontal'),
    }),
    createIconButton({
      label: 'Top to bottom reveal',
      icon: icons.vertical,
      pressed: state.sliderDirection === 'vertical',
      disabled: sliderControlsDisabled,
      onClick: () => setSliderDirection('vertical'),
    }),
  );
  sliderSlot.append(directionGroup);

  const replaceSlot = el('div', 'toolbarSlot replaceSlot');
  const replaceGroup = el('div', 'toolbarGroup replaceGroup');
  replaceGroup.append(createReplaceControl('before'), createReplaceControl('after'));
  replaceSlot.append(replaceGroup);

  toolbar.append(modeSlot, alignSlot, sliderSlot, replaceSlot);

  return toolbar;
}

function renderAlignmentPanel(): HTMLElement {
  const panel = el('nav', 'alignmentPanel');
  panel.setAttribute('aria-label', 'Alignment controls');

  const activeSlot = state.activeAlignmentSlot;
  const activeAlignment = state[activeSlot].alignment;

  const topRow = el('div', 'alignmentPanelRow alignmentPanelTopRow');
  const targetGroup = el('div', 'toolbarGroup segmented alignmentTargetGroup');
  targetGroup.append(createTargetButton('before'), createTargetButton('after'));
  const doneButton = el('button', 'alignmentDoneButton', 'Done');
  doneButton.type = 'button';
  doneButton.addEventListener('click', exitAlignmentEditor);
  topRow.append(targetGroup, doneButton);

  const zoomLabel = el('label', 'alignmentControlLabel', 'Zoom');
  zoomLabel.htmlFor = 'alignment-zoom';
  const zoomInput = createRangeInput({
    id: 'alignment-zoom',
    className: 'alignmentRange zoomRange',
    min: MIN_ZOOM,
    max: MAX_ZOOM,
    step: ZOOM_STEP,
    value: activeAlignment.zoom,
    label: 'Zoom active photo',
  });
  const zoomValue = el('span', 'alignmentValue zoomValue', formatZoom(activeAlignment.zoom));
  zoomInput.addEventListener('input', () => {
    setActiveAlignmentZoom(Number(zoomInput.value));
  });
  const zoomRow = el('div', 'alignmentPanelRow alignmentControlRow');
  zoomRow.append(zoomLabel, zoomInput, zoomValue);

  const opacityLabel = el('label', 'alignmentControlLabel', 'Opacity');
  opacityLabel.htmlFor = 'alignment-opacity';
  const opacityInput = createRangeInput({
    id: 'alignment-opacity',
    className: 'alignmentRange opacityRange',
    min: MIN_OVERLAY_OPACITY,
    max: MAX_OVERLAY_OPACITY,
    step: OVERLAY_OPACITY_STEP,
    value: state.overlayOpacity,
    label: 'Active overlay opacity',
  });
  opacityInput.addEventListener('input', () => {
    setOverlayOpacity(Number(opacityInput.value));
  });
  const resetButton = el('button', 'alignmentResetButton', 'Reset');
  resetButton.type = 'button';
  resetButton.addEventListener('click', resetActiveAlignment);
  const opacityRow = el('div', 'alignmentPanelRow alignmentControlRow');
  opacityRow.append(opacityLabel, opacityInput, resetButton);

  panel.append(topRow, zoomRow, opacityRow);
  return panel;
}

function createRangeInput(options: {
  id: string;
  className: string;
  min: number;
  max: number;
  step: number;
  value: number;
  label: string;
}): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'range';
  input.id = options.id;
  input.className = options.className;
  input.min = String(options.min);
  input.max = String(options.max);
  input.step = String(options.step);
  input.value = String(options.value);
  input.setAttribute('aria-label', options.label);
  return input;
}

function createTargetButton(slot: PhotoSlot): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `alignmentTargetButton ${state.activeAlignmentSlot === slot ? 'isActive' : ''}`;
  button.setAttribute('aria-pressed', String(state.activeAlignmentSlot === slot));
  button.textContent = slotLabel(slot);
  button.addEventListener('click', () => setActiveAlignmentSlot(slot));
  return button;
}

function createIconButton(options: {
  label: string;
  icon: string;
  pressed?: boolean;
  disabled?: boolean;
  extraClassName?: string;
  onClick: () => void;
}): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `toolbarButton iconButton ${options.extraClassName ?? ''} ${options.pressed ? 'isActive' : ''}`.trim();
  button.disabled = Boolean(options.disabled);
  button.setAttribute('aria-label', options.label);
  if (typeof options.pressed === 'boolean') {
    button.setAttribute('aria-pressed', String(options.pressed));
  }
  button.innerHTML = options.icon;
  button.addEventListener('click', options.onClick);
  return button;
}

function createReplaceControl(slot: PhotoSlot): HTMLElement {
  const wrapper = el('div', 'replaceControl');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toolbarButton replaceButton';
  button.setAttribute('aria-label', `Replace ${slotLabel(slot)} photo`);
  button.innerHTML = `${icons.photo}<span>${slotLabel(slot)}</span>`;

  const input = createFileInput(slot);
  button.addEventListener('click', () => openFileInput(input));

  wrapper.append(button, input);
  return wrapper;
}

function createFileInput(slot: PhotoSlot): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.className = 'fileInput';
  input.setAttribute('aria-label', `Choose ${slotLabel(slot)} photo`);
  input.addEventListener('change', () => {
    const file = input.files?.[0] ?? null;
    void handleFileSelection(slot, file);
  });
  return input;
}

function openFileInput(input: HTMLInputElement): void {
  input.value = '';
  input.click();
}

async function handleFileSelection(slot: PhotoSlot, file: File | null): Promise<void> {
  if (!file) {
    return;
  }

  selectionTokens[slot] += 1;
  const token = selectionTokens[slot];
  revokeSlotUrl(slot);
  const alignment = createDefaultAlignment();

  if (!file.type.startsWith('image/')) {
    state[slot] = {
      file: null,
      url: null,
      loading: false,
      error: 'Choose an image file.',
      alignment,
    };
    render();
    return;
  }

  const url = URL.createObjectURL(file);
  state[slot] = {
    file,
    url,
    error: null,
    loading: true,
    alignment,
  };
  render();

  try {
    await decodeImage(url);
    if (selectionTokens[slot] !== token) {
      return;
    }
    state[slot] = {
      file,
      url,
      error: null,
      loading: false,
      alignment,
    };
    render();
  } catch {
    if (selectionTokens[slot] !== token) {
      URL.revokeObjectURL(url);
      return;
    }
    URL.revokeObjectURL(url);
    state[slot] = {
      file: null,
      url: null,
      loading: false,
      error: 'Could not load that image.',
      alignment,
    };
    render();
  }
}

function decodeImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Image failed to load'));
    image.src = url;
  });
}

function setMode(mode: CompareMode): void {
  if (state.mode === mode) {
    return;
  }
  state.mode = mode;
  safeStorageSet(STORAGE_KEYS.mode, mode);
  render();
}

function setSliderDirection(direction: SliderDirection): void {
  if (state.sliderDirection === direction) {
    return;
  }
  state.sliderDirection = direction;
  safeStorageSet(STORAGE_KEYS.sliderDirection, direction);
  render();
}

function setSliderValue(value: number): void {
  state.sliderValue = clamp(value, 0, 1);
  applySliderValueToDom();
}

function applySliderValueToDom(): void {
  const slider = app.querySelector<HTMLElement>('.sliderComparison');
  if (slider) {
    updateSliderElementAttributes(slider);
  }
}

function updateSliderElementAttributes(slider: HTMLElement): void {
  const percentage = `${state.sliderValue * 100}%`;
  const inversePercentage = `${(1 - state.sliderValue) * 100}%`;
  const roundedValue = Math.round(state.sliderValue * 100);

  slider.style.setProperty('--slider-pct', percentage);
  slider.style.setProperty('--slider-inverse-pct', inversePercentage);
  slider.setAttribute('aria-valuenow', String(roundedValue));
  slider.setAttribute('aria-valuetext', `${roundedValue} percent`);
}

function enterAlignmentEditor(): void {
  state.isAligning = true;
  render();
}

function exitAlignmentEditor(): void {
  state.isAligning = false;
  render();
}

function setActiveAlignmentSlot(slot: PhotoSlot): void {
  if (state.activeAlignmentSlot === slot) {
    return;
  }
  state.activeAlignmentSlot = slot;
  render();
}

function setActiveAlignmentZoom(zoom: number): void {
  const alignment = state[state.activeAlignmentSlot].alignment;
  alignment.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  applyAlignmentToDom(state.activeAlignmentSlot);
  updateZoomControls();
}

function setOverlayOpacity(opacity: number): void {
  state.overlayOpacity = clamp(opacity, MIN_OVERLAY_OPACITY, MAX_OVERLAY_OPACITY);
  const activeLayer = app.querySelector<HTMLElement>('.activeLayer');
  if (activeLayer) {
    activeLayer.style.opacity = String(state.overlayOpacity);
  }
}

function resetActiveAlignment(): void {
  state[state.activeAlignmentSlot].alignment = createDefaultAlignment();
  applyAlignmentToDom(state.activeAlignmentSlot);
  updateZoomControls();
}

function nudgeActiveAlignment(deltaX: number, deltaY: number): void {
  const alignment = state[state.activeAlignmentSlot].alignment;
  alignment.panX += deltaX;
  alignment.panY += deltaY;
  applyAlignmentToDom(state.activeAlignmentSlot);
}

function adjustActiveZoom(delta: number): void {
  setActiveAlignmentZoom(state[state.activeAlignmentSlot].alignment.zoom + delta);
}

function updateZoomControls(): void {
  const zoom = state[state.activeAlignmentSlot].alignment.zoom;
  const zoomRange = app.querySelector<HTMLInputElement>('.zoomRange');
  const zoomValue = app.querySelector<HTMLElement>('.zoomValue');
  if (zoomRange) {
    zoomRange.value = String(zoom);
  }
  if (zoomValue) {
    zoomValue.textContent = formatZoom(zoom);
  }
}

function applyAlignmentToDom(slot: PhotoSlot): void {
  app.querySelectorAll<HTMLElement>(`[data-alignment-slot="${slot}"]`).forEach((element) => {
    applyAlignmentStyles(element, state[slot].alignment);
  });
}

function applyAlignmentStyles(element: HTMLElement, alignment: AlignmentState): void {
  element.style.setProperty('--align-zoom', String(alignment.zoom));
  element.style.setProperty('--align-pan-x', `${alignment.panX * 100}%`);
  element.style.setProperty('--align-pan-y', `${alignment.panY * 100}%`);
}

function hasAnyAlignment(): boolean {
  return hasNonDefaultAlignment(state.before.alignment) || hasNonDefaultAlignment(state.after.alignment);
}

function hasNonDefaultAlignment(alignment: AlignmentState): boolean {
  return (
    Math.abs(alignment.zoom - DEFAULT_ALIGNMENT.zoom) > ALIGNMENT_TOLERANCE ||
    Math.abs(alignment.panX - DEFAULT_ALIGNMENT.panX) > ALIGNMENT_TOLERANCE ||
    Math.abs(alignment.panY - DEFAULT_ALIGNMENT.panY) > ALIGNMENT_TOLERANCE
  );
}

function observeContainedCrop(selector: string, referenceSlot: PhotoSlot): void {
  const container = app.querySelector<HTMLElement>(selector);
  if (!container) {
    return;
  }

  const updateCrop = () => updateContainedCrop(container, referenceSlot);
  updateCrop();

  const referenceImage = container.querySelector<HTMLImageElement>(`[data-alignment-slot="${referenceSlot}"]`);
  if (referenceImage && !referenceImage.complete) {
    referenceImage.addEventListener('load', updateCrop, { once: true });
  }

  contentCropObserver = new ResizeObserver(updateCrop);
  contentCropObserver.observe(container);
}

function updateContainedCrop(container: HTMLElement, referenceSlot: PhotoSlot): void {
  const referenceImage = container.querySelector<HTMLImageElement>(`[data-alignment-slot="${referenceSlot}"]`);
  const naturalWidth = referenceImage?.naturalWidth ?? 0;
  const naturalHeight = referenceImage?.naturalHeight ?? 0;
  const viewportWidth = container.clientWidth;
  const viewportHeight = container.clientHeight;

  if (!naturalWidth || !naturalHeight || !viewportWidth || !viewportHeight) {
    setCropVariables(container, 0, 0, 0, 0);
    return;
  }

  const imageAspect = naturalWidth / naturalHeight;
  const viewportAspect = viewportWidth / viewportHeight;
  let displayedWidth = viewportWidth;
  let displayedHeight = viewportHeight;

  if (imageAspect > viewportAspect) {
    displayedHeight = viewportWidth / imageAspect;
  } else {
    displayedWidth = viewportHeight * imageAspect;
  }

  const left = Math.max(0, (viewportWidth - displayedWidth) / 2);
  const top = Math.max(0, (viewportHeight - displayedHeight) / 2);
  const right = Math.max(0, viewportWidth - left - displayedWidth);
  const bottom = Math.max(0, viewportHeight - top - displayedHeight);

  setCropVariables(container, top, right, bottom, left);
}

function setCropVariables(container: HTMLElement, top: number, right: number, bottom: number, left: number): void {
  container.style.setProperty('--crop-top', `${top}px`);
  container.style.setProperty('--crop-right', `${right}px`);
  container.style.setProperty('--crop-bottom', `${bottom}px`);
  container.style.setProperty('--crop-left', `${left}px`);
}

function observeSideBySideLayout(): void {
  const comparison = app.querySelector<HTMLElement>('.sideBySide');
  if (!comparison) {
    return;
  }

  const updateClass = (width: number, height: number) => {
    comparison.classList.toggle('isTall', height > width);
    comparison.classList.toggle('isWide', width >= height);
  };

  const rect = comparison.getBoundingClientRect();
  updateClass(rect.width, rect.height);

  sideBySideObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) {
      return;
    }
    updateClass(entry.contentRect.width, entry.contentRect.height);
  });
  sideBySideObserver.observe(comparison);
}

function attachSliderInteractions(slider: HTMLElement): void {
  slider.addEventListener('pointerdown', (event) => {
    const now = performance.now();
    if (lastTap && now - lastTap.time <= 300 && distance(lastTap.x, lastTap.y, event.clientX, event.clientY) <= 40) {
      event.preventDefault();
      slider.focus();
      lastTap = null;
      setSliderValue(0.5);
      return;
    }

    activePointerId = event.pointerId;
    pointerStart = {
      x: event.clientX,
      y: event.clientY,
      time: now,
    };
    slider.focus();
    slider.setPointerCapture(event.pointerId);
    event.preventDefault();
    updateSliderFromPointer(event, slider);
  });

  slider.addEventListener('pointermove', (event) => {
    if (activePointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    updateSliderFromPointer(event, slider);
  });

  slider.addEventListener('pointerup', (event) => {
    if (activePointerId !== event.pointerId) {
      return;
    }
    finishPointerInteraction(event, slider, true);
  });

  slider.addEventListener('pointercancel', (event) => {
    if (activePointerId !== event.pointerId) {
      return;
    }
    finishPointerInteraction(event, slider, false);
  });

  slider.addEventListener('keydown', (event) => {
    const smallStep = 0.02;
    const largeStep = 0.1;
    const step = event.shiftKey ? largeStep : smallStep;
    let nextValue: number | null = null;

    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        nextValue = state.sliderValue - step;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        nextValue = state.sliderValue + step;
        break;
      case 'Home':
        nextValue = 0;
        break;
      case 'End':
        nextValue = 1;
        break;
      case 'Enter':
      case ' ':
        nextValue = 0.5;
        break;
      default:
        return;
    }

    event.preventDefault();
    setSliderValue(nextValue);
  });
}

function attachAlignmentInteractions(editor: HTMLElement): void {
  editor.addEventListener('pointerdown', (event) => {
    editor.focus();
    alignmentPointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    editor.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  editor.addEventListener('pointermove', (event) => {
    if (!alignmentPointer || alignmentPointer.id !== event.pointerId) {
      return;
    }

    const rect = editor.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const deltaX = (event.clientX - alignmentPointer.x) / width;
    const deltaY = (event.clientY - alignmentPointer.y) / height;

    alignmentPointer.x = event.clientX;
    alignmentPointer.y = event.clientY;
    nudgeActiveAlignment(deltaX, deltaY);
    event.preventDefault();
  });

  editor.addEventListener('pointerup', (event) => {
    if (!alignmentPointer || alignmentPointer.id !== event.pointerId) {
      return;
    }
    finishAlignmentPointer(editor, event.pointerId);
  });

  editor.addEventListener('pointercancel', (event) => {
    if (!alignmentPointer || alignmentPointer.id !== event.pointerId) {
      return;
    }
    finishAlignmentPointer(editor, event.pointerId);
  });

  editor.addEventListener('keydown', (event) => {
    const panStep = event.shiftKey ? 0.05 : 0.01;
    let handled = true;

    switch (event.key) {
      case 'ArrowLeft':
        nudgeActiveAlignment(-panStep, 0);
        break;
      case 'ArrowRight':
        nudgeActiveAlignment(panStep, 0);
        break;
      case 'ArrowUp':
        nudgeActiveAlignment(0, -panStep);
        break;
      case 'ArrowDown':
        nudgeActiveAlignment(0, panStep);
        break;
      case '+':
      case '=':
        adjustActiveZoom(0.05);
        break;
      case '-':
        adjustActiveZoom(-0.05);
        break;
      case '0':
        resetActiveAlignment();
        break;
      default:
        handled = false;
        break;
    }

    if (handled) {
      event.preventDefault();
    }
  });
}

function finishAlignmentPointer(editor: HTMLElement, pointerId: number): void {
  try {
    editor.releasePointerCapture(pointerId);
  } catch {
    // Pointer capture may already be released by the browser.
  }
  alignmentPointer = null;
}

function finishPointerInteraction(event: PointerEvent, slider: HTMLElement, canCountAsTap: boolean): void {
  try {
    slider.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer capture may already be released by the browser.
  }

  if (canCountAsTap && pointerStart) {
    const elapsed = performance.now() - pointerStart.time;
    const moved = distance(pointerStart.x, pointerStart.y, event.clientX, event.clientY);
    if (elapsed <= 250 && moved <= 10) {
      lastTap = {
        x: event.clientX,
        y: event.clientY,
        time: performance.now(),
      };
    } else {
      lastTap = null;
    }
  }

  activePointerId = null;
  pointerStart = null;
}

function updateSliderFromPointer(event: PointerEvent, slider: HTMLElement): void {
  const rect = slider.getBoundingClientRect();
  const rawValue =
    state.sliderDirection === 'horizontal'
      ? (event.clientX - rect.left) / rect.width
      : (event.clientY - rect.top) / rect.height;
  setSliderValue(rawValue);
}

function revokeSlotUrl(slot: PhotoSlot): void {
  const url = state[slot].url;
  if (url) {
    URL.revokeObjectURL(url);
  }
  state[slot].url = null;
}

function slotLabel(slot: PhotoSlot): string {
  return slot === 'before' ? 'Before' : 'After';
}

function oppositeSlot(slot: PhotoSlot): PhotoSlot {
  return slot === 'before' ? 'after' : 'before';
}

function formatZoom(zoom: number): string {
  return `${zoom.toFixed(2)}×`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}
