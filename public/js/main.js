// Highlight selected option on click
document.addEventListener('change', (e) => {
  if (e.target.type === 'radio') {
    const group = document.querySelectorAll(`input[name="${e.target.name}"]`);
    group.forEach(r => r.closest('.option-label')?.classList.remove('selected'));
    e.target.closest('.option-label')?.classList.add('selected');
  }
});

// Add selected style via CSS class
const style = document.createElement('style');
style.textContent = `.option-label.selected { border-color: var(--primary); background: #f5f5ff; font-weight: 500; }`;
document.head.appendChild(style);
