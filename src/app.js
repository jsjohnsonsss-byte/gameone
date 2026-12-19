export function mount(root = document.body) {
  const shell = document.createElement('main');
  shell.className = 'app-shell';

  const heading = document.createElement('h1');
  heading.textContent = "Мобильная мини-игра «Сапёр» на чистом HTML5 Canvas и JS (раз";

  const note = document.createElement('p');
  note.textContent = "Мобильная мини-игра «Сапёр» на чистом HTML5 Canvas и JS (разбей на index.html, style.css и game.js до 300 строк каждый) с выбором сложности, таймером и подсчётом побед.";

  shell.append(heading, note);
  root.append(shell);
  return shell;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => mount(), { once: true });
} else {
  mount();
}
