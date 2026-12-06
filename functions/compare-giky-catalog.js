function compare_giky_catalog(params, _settings, resources) {
  const maxBytes = 2 * 1024 * 1024;
  const slugPattern = /^[a-z0-9][a-z0-9._-]{0,100}$/i;
  const tokenPattern = /^[a-z0-9][a-z0-9._/*-]{0,95}$/i;
  const pricePattern = /^\d{1,9}(?:\.\d{1,12})?$/;
  const plainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const token = (value) => typeof value === "string" && tokenPattern.test(value);
  const price = (value) => typeof value === "string" && pricePattern.test(value);

  const { model, previous, current } = params ?? {};
  if (typeof model !== "string" || !slugPattern.test(model)) {
    throw new Error("Enter the exact model slug from the catalog.");
  }
  if (typeof previous !== "string" || typeof current !== "string" || previous === current) {
    throw new Error("Select two different JSON snapshot attachments.");
  }

  function snapshot(id) {
    const found = (resources?.attachments ?? []).filter((attachment) => attachment?.id === id);
    const url = found.length === 1 ? found[0].url : null;
    if (typeof url !== "string" || !/^data:(?:application\/(?:json|octet-stream)|text\/plain)?(?:;charset=utf-8)?;base64,/i.test(url)) {
      throw new Error("Select a JSON attachment available to the offline plugin.");
    }
    const encoded = url.slice(url.indexOf(",") + 1);
    if (encoded.length > 4 * Math.ceil(maxBytes / 3)) {
      throw new Error("Each snapshot must be at most 2 MiB.");
    }
    let value;
    try {
      const decoded = atob(encoded);
      if (decoded.length > maxBytes) throw new Error();
      const bytes = Uint8Array.from(decoded, (byte) => byte.charCodeAt(0));
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw new Error("Each snapshot must be valid UTF-8 JSON and at most 2 MiB.");
    }
    if (!plainObject(value) || typeof value.currency !== "string" || !/^[A-Z]{3}$/.test(value.currency)
        || !Array.isArray(value.models) || value.models.length > 512) {
      throw new Error("Expected a Giky catalog with a currency and a models array.");
    }
    const matches = value.models.filter((row) => row?.slug === model);
    if (matches.length !== 1 || !Array.isArray(matches[0].prices) || matches[0].prices.length > 512) {
      throw new Error("Each snapshot must contain one matching model with a valid price list.");
    }
    return { currency: value.currency, rows: rates(matches[0].prices) };
  }

  function rates(rows) {
    const byCondition = new Map();
    for (const row of rows) {
      if (!plainObject(row) || !token(row.operation) || !token(row.unit) || !price(row.amount)) {
        throw new Error("The selected model contains an invalid rate.");
      }
      const { operation, unit, amount, resolution = null, duration = null, inputImageFee = null } = row;
      const when = row.when ?? {};
      if ((resolution !== null && !token(resolution))
          || (duration !== null && (!Number.isFinite(duration) || duration < 0 || duration > 1200))
          || !plainObject(when) || Object.keys(when).length > 24
          || !Object.entries(when).every(([key, value]) => token(key)
            && (token(value) || Number.isFinite(value) || typeof value === "boolean"))) {
        throw new Error("The selected model contains unsupported pricing conditions.");
      }
      if (inputImageFee !== null && (!plainObject(inputImageFee) || !price(inputImageFee.amount)
          || !Number.isInteger(inputImageFee.free) || inputImageFee.free < 0 || inputImageFee.free > 100)) {
        throw new Error("The selected model contains an invalid input-image fee.");
      }
      const condition = { operation, unit, resolution, duration,
        when: Object.fromEntries(Object.keys(when).sort().map((key) => [key, when[key]])) };
      const key = JSON.stringify(condition);
      if (byCondition.has(key)) {
        throw new Error("Multiple pricing rows share the same conditions.");
      }
      const fee = inputImageFee === null ? null : { amount: inputImageFee.amount, free: inputImageFee.free };
      byCondition.set(key, { condition, rate: { amount, inputImageFee: fee } });
    }
    return byCondition;
  }

  function samePrice(first, second) {
    const canonical = (value) => value.replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
    return canonical(first) === canonical(second);
  }

  function sameRate(first, second) {
    if (!first || !second || !samePrice(first.amount, second.amount)) return false;
    const a = first.inputImageFee;
    const b = second.inputImageFee;
    if (!a || !b) return a === b;
    return a.free === b.free && samePrice(a.amount, b.amount);
  }

  const from = snapshot(previous);
  const to = snapshot(current);
  if (from.currency !== to.currency) throw new Error("Compare snapshots in the same currency.");
  const changes = [];
  const keys = [...new Set([...from.rows.keys(), ...to.rows.keys()])].sort();
  for (const key of keys) {
    const before = from.rows.get(key);
    const after = to.rows.get(key);
    const oldRate = before?.rate ?? null;
    const newRate = after?.rate ?? null;
    if (sameRate(oldRate, newRate)) continue;
    changes.push({
      condition: (after ?? before).condition,
      change: !before ? "added" : !after ? "removed" : "changed",
      previous: oldRate,
      current: newRate,
    });
  }
  return {
    model,
    currency: to.currency,
    changeCount: changes.length,
    changes: changes.slice(0, 30),
    truncated: changes.length > 30,
    source: "User-selected saved catalog snapshots",
    reference: "https://gikyapi.com/docs/",
  };
}
