import {addressMatches, bucket, displayAddress, label} from './house-address.js';

async function read(name) {
  const response = await fetch(new URL('./house-map/' + name + '.json', import.meta.url));
  if (!response.ok) throw Error('Не удалось загрузить данные');
  return response.json();
}

export function mount(form, slug, clear, show) {
  const input = form.querySelector('input');
  const status = form.querySelector('output');
  const choices = form.querySelector('.district-choices');
  let version = 0;
  function cancel() {
    version++;
    choices.replaceChildren();
    status.textContent = '';
  }
  input.addEventListener('input', () => { cancel(); clear(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    cancel();
    const run = version;
    const address = displayAddress(input.value.trim());
    if (!address) {
      status.textContent = 'Введите улицу и номер дома.';
      return;
    }
    input.blur();
    status.textContent = 'Ищем дом…';
    async function open(result) {
      const selection = ++version;
      choices.replaceChildren();
      const {hit, name, number} = result;
      let tile;
      try {
        tile = hit[4] ? await read('t' + hit[3]) : [];
      } catch {
        if (selection === version) status.textContent = 'Не удалось загрузить дом. Повторите поиск.';
        return;
      }
      if (selection !== version) return;
      const title = label(name, number);
      status.textContent = '';
      input.value = title;
      show(title, hit, tile.find(row => row[0] === hit[4]));
    }
    try {
      const [index, rows] = await Promise.all([read('index'), read('a' + bucket(address.street))]);
      if (run !== version) return;
      const {results, variants} = addressMatches(rows, address, hit => index.districts[hit[2]]?.[0] === slug);
      if (results.length === 1) { await open(results[0]); return; }
      const options = results.length ? results : [...variants.values()];
      status.textContent = options.length ? 'Выберите нужный дом.' : 'В этом районе такой адрес не найден. Проверьте номер и корпус.';
      for (const result of options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label(result.name, result.number);
        button.onclick = () => open(result);
        choices.append(button);
      }
    } catch {
      if (version === run) status.textContent = 'Не удалось загрузить адреса. Повторите поиск.';
    }
  });
  return cancel;
}
