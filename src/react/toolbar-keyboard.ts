/** Native and host-supplied fields own their caret, value and option keys. */
export function isToolbarField(target: EventTarget | null): boolean {
  return Boolean((target as Element | null)?.closest?.(
    'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox],[role=spinbutton],[role=slider]',
  ));
}

/** Move focus to a toolbar control, skipping controls the browser cannot focus. */
export function focusToolbarControl(toolbar: HTMLElement, key: string, contextual = false): boolean {
  const candidates = contextual ? 'button,input,select,[tabindex],a[href],textarea' : 'button,input,select,[tabindex]';
  const controls = [...toolbar.querySelectorAll<HTMLElement>(
    `:is(${candidates}):not(:disabled,input[type=hidden],input[type=file],[tabindex="-1"])`,
  )].filter(control => control.closest('[role="toolbar"]') === toolbar
    && !control.closest('[hidden],[inert],[aria-hidden="true"]'));
  const focusRoot = toolbar.getRootNode() as Document | ShadowRoot;
  const current = controls.indexOf(focusRoot.activeElement as HTMLElement);
  const direction = toolbar.ownerDocument.defaultView?.getComputedStyle(toolbar).direction === 'rtl' ? -1 : 1;
  const step = key === 'Home' ? 1 : key === 'End' ? -1 : key === 'ArrowRight' ? direction : -direction;
  let target = key === 'Home' ? 0 : key === 'End' ? controls.length - 1
    : current < 0 ? step > 0 ? 0 : controls.length - 1 : current + step;
  // Hidden styles can exclude a control without changing its attributes.
  for (let attempted = 0; attempted < controls.length; attempted++, target += step) {
    const control = controls[(target + controls.length) % controls.length];
    control.focus();
    if (focusRoot.activeElement === control) return true;
  }
  return false;
}
