let opener;
const dialog=document.querySelector('#map-dialog');
document.querySelectorAll('[data-map-info]').forEach(button=>button.addEventListener('click',()=>{opener=button;dialog.showModal();dialog.querySelector('.close').focus()}));
dialog?.querySelector('.close').addEventListener('click',()=>dialog.close());
dialog?.addEventListener('close',()=>opener?.focus());

// A small, progressively enhanced disclosure keeps the full main menu reachable
// without crowding mobile screens. With scripting disabled, every link remains visible.
(() => {
  const header = document.querySelector('.header-inner');
  const nav = header?.querySelector('nav[aria-label="Huvudmeny"]');
  if (!nav) return;
  const mobile = window.matchMedia('(max-width: 850px)');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'nav-toggle';
  toggle.textContent = 'Meny';
  nav.id ||= 'main-navigation';
  toggle.setAttribute('aria-controls', nav.id);
  toggle.hidden = true;
  nav.before(toggle);
  let expanded = false;
  function render() {
    const isMobile = mobile.matches;
    const focusInNav = nav.contains(document.activeElement);
    toggle.hidden = !isMobile;
    nav.hidden = isMobile && !expanded;
    toggle.setAttribute('aria-expanded', String(!isMobile || expanded));
    if (nav.hidden && focusInNav) toggle.focus();
    if (!isMobile && document.activeElement === toggle) nav.querySelector('a')?.focus();
  }
  toggle.addEventListener('click', () => { expanded = !expanded; render(); });
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mobile.matches && expanded) {
      expanded = false;
      render();
      toggle.focus();
      event.preventDefault();
    }
  });
  mobile.addEventListener('change', () => { expanded = false; render(); });
  render();
  const main = document.querySelector('main#innehall');
  if (main && !main.hasAttribute('tabindex')) main.tabIndex = -1;
})();
