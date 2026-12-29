/** Small helper: create an element with a class, text and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className = '', text = '', ...children: Node[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  node.append(...children);
  return node;
}

export function button(label: string, hint: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', 'btn', label);
  node.type = 'button';
  node.title = hint;
  node.addEventListener('click', onClick);
  return node;
}
