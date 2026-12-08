// "Commission a chin": three fields, checked in the browser, sent nowhere.
// Errors appear under their field after a first submit, then update as the
// visitor types; the first invalid field takes focus.
import { icon } from '../ui/icons';

type Rule = { el: HTMLInputElement | HTMLTextAreaElement; check: (v: string) => string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function initContact() {
  const form = document.querySelector<HTMLFormElement>('#enquiry');
  const done = document.querySelector<HTMLElement>('#enquiry-done');
  const doneText = document.querySelector<HTMLElement>('#enquiry-done-text');
  const again = document.querySelector<HTMLButtonElement>('#enquiry-again');
  if (!form || !done || !doneText || !again) return;

  const field = <T extends HTMLElement>(id: string) => form.querySelector<T>(`#${id}`)!;
  const rules: Rule[] = [
    { el: field<HTMLInputElement>('f-name'), check: (v) => (v.trim() ? '' : 'Enter your name.') },
    {
      el: field<HTMLInputElement>('f-email'),
      check: (v) => (!v.trim() ? 'Enter an email address.'
        : EMAIL.test(v.trim()) ? '' : 'Enter an email address in the form name@example.com.'),
    },
    {
      el: field<HTMLTextAreaElement>('f-message'),
      check: (v) => (v.trim().length >= 10 ? '' : 'Write at least a sentence about the chin.'),
    },
  ];

  let submitted = false;

  const validate = (r: Rule) => {
    const msg = r.check(r.el.value);
    const err = form.querySelector<HTMLElement>(`#${r.el.id}-error`)!;
    r.el.setAttribute('aria-invalid', String(!!msg));
    err.hidden = !msg;
    err.innerHTML = msg ? `${icon('warning')}<span>${msg}</span>` : '';
    return !msg;
  };

  for (const r of rules) {
    r.el.addEventListener('input', () => { if (submitted) validate(r); });
    r.el.addEventListener('blur', () => { if (submitted || r.el.value) validate(r); });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitted = true;
    const results = rules.map(validate);
    const firstBad = rules[results.indexOf(false)];
    if (firstBad) { firstBad.el.focus(); return; }

    const first = rules[0].el.value.trim().split(/\s+/)[0];
    doneText.textContent = `Thank you, ${first}. This form is a demonstration, so nothing was sent. For a real chin, write to the address on the left.`;
    form.hidden = true;
    done.hidden = false;
    done.focus();
  });

  again.addEventListener('click', () => {
    form.reset();
    submitted = false;
    rules.forEach((r) => {
      r.el.removeAttribute('aria-invalid');
      const err = form.querySelector<HTMLElement>(`#${r.el.id}-error`)!;
      err.hidden = true;
      err.textContent = '';
    });
    done.hidden = true;
    form.hidden = false;
    rules[0].el.focus();
  });
}
