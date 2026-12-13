const form = document.getElementById('filters')
const list = document.getElementById('players')
const rows = Array.from(list.children, element => ({
  element,
  name: element.querySelector('strong').textContent.toLowerCase(),
  data: element.dataset,
}))

function update() {
  const fields = new FormData(form)
  const query = fields.get('query').trim().toLowerCase()
  const set = fields.get('set')
  const sort = fields.get('sort')
  const matches = rows.filter(({ name, data }) =>
    name.includes(query) && (!set || set === data.set || set === data.mini) &&
    ['role', 'nation', 'status'].every(key => !fields.get(key) || fields.get(key) === data[key]))
  if (sort === 'name') matches.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  if (sort === 'low' || sort === 'high') {
    matches.sort((a, b) => (a.data.price - b.data.price) * (sort === 'low' ? 1 : -1))
  }
  list.replaceChildren(...matches.map(row => row.element))
  form.querySelector('output').value = matches.length ? matches.length + ' of ' + rows.length + ' players' : 'No matches. Try clearing filters.'
}

form.hidden = false
form.addEventListener('input', update)
form.addEventListener('submit', event => event.preventDefault())
// Read values after the browser finishes restoring the default selections.
form.addEventListener('reset', () => setTimeout(update, 0))
window.addEventListener('pageshow', update)
