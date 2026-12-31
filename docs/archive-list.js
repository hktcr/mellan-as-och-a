(() => {
  const table = document.querySelector('#archive-year-table');
  const controls = document.querySelector('#archive-list-controls');
  if (!table || !controls) return;
  const query = document.querySelector('#archive-search');
  const order = document.querySelector('#archive-order');
  const reset = document.querySelector('#archive-reset');
  const count = document.querySelector('#archive-count');
  const empty = document.querySelector('#archive-empty');
  const heading = document.querySelector('#archive-number-heading');
  const body = table.tBodies[0];
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('sv');
  const rows = Array.from(body.rows, row => ({
    row,
    number: Number(row.cells[0].textContent),
    name: normalize(row.cells[1].textContent)
  }));
  function render() {
    const terms = normalize(query.value.trim()).split(/\s+/).filter(Boolean);
    const descending = order.value === 'desc';
    const sorted = [...rows].sort((a, b) => descending ? b.number - a.number : a.number - b.number);
    let visible = 0;
    const fragment = document.createDocumentFragment();
    for (const {row, name} of sorted) {
      row.hidden = !terms.every(term => name.includes(term));
      if (!row.hidden) visible++;
      fragment.append(row);
    }
    body.append(fragment);
    heading.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
    count.textContent = visible === 1 ? '1 art visas av ' + rows.length : visible + ' av ' + rows.length + ' arter visas';
    empty.hidden = visible !== 0;
  }
  query.addEventListener('input', render);
  order.addEventListener('change', render);
  reset.addEventListener('click', () => {
    query.value = '';
    order.value = 'asc';
    render();
    query.focus();
  });
  controls.hidden = false;
  render();
})();
