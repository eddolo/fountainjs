export function createOutlineFilePicker(owner, label, inputLabel, accept, upload) {
  const button = owner.createElement('button');
  button.type = 'button';
  button.textContent = label;
  const input = owner.createElement('input');
  input.type = 'file';
  input.hidden = true;
  if (accept) input.accept = accept;
  input.setAttribute('aria-label', inputLabel);
  let available = false;
  let pending = false;
  function setAvailable(value) {
    available = value;
    button.disabled = pending || !available;
  }
  button.addEventListener('mousedown', event => { if (event.button === 0) event.preventDefault(); });
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || button.disabled) return;
    pending = true;
    setAvailable(available);
    try { await upload(file); }
    finally {
      pending = false;
      setAvailable(available);
    }
  });
  return { button, input, setAvailable };
}
