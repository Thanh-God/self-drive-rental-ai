const byName = (a, b) => a.name.localeCompare(b.name, "vi") || String(a.id).localeCompare(String(b.id));

/**
 * Cars for the photo strip on the home page: rentable ones first, a different brand each while there are any,
 * then other models, then whatever is left. The order depends only on the data.
 */
export function onePerModel(vehicles, limit) {
  const rest = [...vehicles].sort((a, b) => (b.status === "ACTIVE") - (a.status === "ACTIVE") || byName(a, b));
  const picked = [];
  for (const key of [(car) => car.brandId ?? car.brand, (car) => car.name, (car) => car.id]) {
    const seen = new Set(picked.map(key));
    for (const car of rest) {
      if (picked.length === limit) return picked;
      if (picked.includes(car) || seen.has(key(car))) continue;
      seen.add(key(car));
      picked.push(car);
    }
  }
  return picked;
}

/** One line per model and price, cheapest first. Identical cars are counted, not repeated. */
export function priceRows(vehicles, query = "") {
  const wanted = query.trim().toLocaleLowerCase("vi");
  const rows = new Map();
  for (const car of [...vehicles].sort(byName)) {
    if (wanted && !`${car.name} ${car.brand} ${car.plate}`.toLocaleLowerCase("vi").includes(wanted)) continue;
    const key = [car.name, car.price, car.seats, car.transmission].join("|");
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { key, id: car.id, name: car.name, price: car.price, seats: car.seats, transmission: car.transmission, category: car.category, count: 1 });
  }
  return [...rows.values()].sort((a, b) => a.price - b.price || byName(a, b));
}
