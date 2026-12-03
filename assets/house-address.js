import {normalize, splitAddress, streetType} from './street-search.js?v=20261122-house-map';

function sortedWords(street) {
  return normalize(street).split(' ').sort().join(' ');
}

export function bucket(street) {
  let hash = 0;
  for (const char of sortedWords(street)) hash = (hash * 31 + char.charCodeAt(0)) % 128;
  return hash;
}

function formatNumber(number) {
  return number.replace(/(\d)(вл|к|с)(?=\d)/g, '$1 $2. ');
}

export function label(name, number) {
  return name + ', ' + formatNumber(number);
}

export function displayAddress(raw) {
  const query = raw.replace(/(зеленоград[ ,]+)(?:корпус|корп|к)\.?\s*(?=\d)/i, '$1');
  return splitAddress(query);
}

export function addressMatches(rows, address, accepts) {
  const key = sortedWords(address.street);
  const type = streetType(address.street);
  const found = new Map();
  const variants = new Map();
  const collect = (target, name, number, hits) => {
    for (const hit of hits) {
      if (!accepts(hit)) continue;
      const id = hit[4] || hit.slice(0, 2).join(',');
      if (!target.has(id)) target.set(id, {name, number, hit});
    }
  };
  for (const [name, alias, numbers] of rows) {
    const kind = streetType(alias) || streetType(name);
    if (sortedWords(alias) !== key || (type && kind && type !== kind)) continue;
    collect(found, name, address.number, numbers[address.number] || []);
    if (/^\d+$/.test(address.number)) {
      for (const [number, hits] of Object.entries(numbers)) {
        if (number.startsWith(address.number) && /^[а-я]/.test(number.slice(address.number.length))) {
          collect(variants, name, number, hits);
        }
      }
    }
  }
  return {results: [...found.values()], variants};
}
