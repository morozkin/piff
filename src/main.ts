import './style.css';
import { icons } from './icons';

type CompareMode = 'side-by-side' | 'slider';
type SliderDirection = 'horizontal' | 'vertical';
type PhotoSlot = 'before' | 'after';

interface PhotoState {
  file: File | null;
  url: string | null;
  error: string | null;
  loading: boolean;
}

interface AppState {
  before: PhotoState;
  after: PhotoState;
  mode: CompareMode;
  sliderDirection: SliderDirection;
  sliderValue: number;
}

const STORAGE_KEYS = {
  mode: 'piff.mode',
  sliderDirection: 'piff.sliderDirection',
} as const;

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
};

const selectionTokens: Record<PhotoSlot, number> = {
  before: 0,
  after: 0,
};

let sideBySideObserver: ResizeObserver | null = null;
let activePointerId: number | null = null;
let pointerStart: { x: number; y: number; time: number } | null = null;
let lastTap: { x: number; y: number; time: number } | null = null;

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
  };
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
  activePointerId = null;

  const shell = el('div', 'appShell');
  const main = el('main', areBothPhotosReady() ? 'mainArea comparisonArea' : 'mainArea selectionArea');

  if (areBothPhotosReady()) {
    main.append(renderComparison());
    shell.append(main, renderToolbar());
  } else {
    main.append(renderSelectionView());
    shell.append(main);
  }

  app.replaceChildren(shell);

  if (areBothPhotosReady() && state.mode === 'side-by-side') {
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
  image.src = state[slot].url ?? '';
  image.alt = `${slotLabel(slot)} photo`;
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
  afterImage.className = 'baseImage';
  afterImage.src = state.after.url ?? '';
  afterImage.alt = 'After photo';
  base.append(afterImage);

  const afterBadgeLayer = el('div', 'afterBadgeLayer');
  const afterBadge = el('span', 'badge afterBadge', 'After');
  afterBadgeLayer.append(afterBadge);

  const reveal = el('div', 'revealLayer');
  const beforeImage = document.createElement('img');
  beforeImage.className = 'revealImage';
  beforeImage.src = state.before.url ?? '';
  beforeImage.alt = 'Before photo';
  const beforeBadge = el('span', 'badge beforeBadge', 'Before');
  reveal.append(beforeImage, beforeBadge);

  const divider = el('div', 'divider');
  const handle = el('div', 'handle');
  handle.innerHTML = icons.treeLine;
  divider.append(handle);

  comparison.append(base, reveal, afterBadgeLayer, divider);
  attachSliderInteractions(comparison);
  return comparison;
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

  toolbar.append(modeSlot, sliderSlot, replaceSlot);

  return toolbar;
}

function createIconButton(options: {
  label: string;
  icon: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `toolbarButton iconButton ${options.pressed ? 'isActive' : ''}`;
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

  if (!file.type.startsWith('image/')) {
    state[slot] = {
      file: null,
      url: null,
      loading: false,
      error: 'Choose an image file.',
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
