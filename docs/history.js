(() => {
  const query = document.querySelector('#h-search');
  const selection = document.querySelector('#h-filter');
  const rows = [...document.querySelectorAll('#h-table tbody tr')];
  const count = document.querySelector('#h-count');
  if (!query || !selection || !count) return;
  function apply() {
    let n = 0;
    const term = query.value.toLocaleLowerCase('sv').trim();
    for (const row of rows) {
      row.hidden = !(row.textContent.toLocaleLowerCase('sv').includes(term) &&
        (selection.value === 'all' || selection.value === row.dataset.year));
      if (!row.hidden) n++;
    }
    count.textContent = n + (n === 1 ? ' art' : ' arter');
  }
  query.addEventListener('input', apply);
  selection.addEventListener('change', apply);
  apply();
})();
