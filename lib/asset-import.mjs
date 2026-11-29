// Account identifiers are stable sheet column IDs supplied by the server.
// Amounts and statement totals are integer KRW, before any sheet unit conversion.
export function reconcileImageReading(entry, reading) {
  const verified = reading.sameAccount === true && reading.singleAccount === true &&
    reading.uncertain === false && Number.isSafeInteger(entry.balance) &&
    entry.balance === reading.balance && entry.currency === 'KRW' && reading.currency === 'KRW';
  return {
    ...entry,
    extractedBalance: entry.balance,
    observedBalance: Number.isSafeInteger(reading.balance) ? reading.balance : null,
    observedLabel: reading.label,
    verification: verified ? 'verified' : 'review',
    suggestedId: verified ? entry.suggestedId : undefined,
    balance: verified ? entry.balance : null,
    uncertain: !verified,
  };
}

export function deduplicateImageEntries(entries, totals = []) {
  const seen = new Map();
  const indexes = new Map();
  const unique = [];
  entries.forEach((entry, index) => {
    // Unknown balances cannot establish that two accounts are identical.
    const key = Number.isSafeInteger(entry.balance) ? JSON.stringify([
      entry.label.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' '),
      entry.balance, entry.currency,
    ]) : null;
    if (key !== null && seen.has(key)) {
      const target = seen.get(key);
      indexes.set(index, target);
      unique[target].uncertain ||= entry.uncertain;
      unique[target].icon ??= entry.icon;
      unique[target].row ??= entry.row;
    } else {
      indexes.set(index, unique.length);
      if (key !== null) seen.set(key, unique.length);
      unique.push({ ...entry });
    }
  });
  return {
    entries: unique,
    totals: totals.map(total => ({ ...total,
      entryIndexes: [...new Set(total.entryIndexes.map(index => indexes.get(index) ?? -1))],
    })),
    duplicateCount: entries.length - unique.length,
  };
}

export function filterSmallBalances(entries, totals = []) {
  const indexes = new Map();
  const kept = entries.filter((entry, index) => {
    if (entry.currency === 'KRW' && Number.isSafeInteger(entry.balance) && entry.balance <= 100_000) return false;
    indexes.set(index, indexes.size);
    return true;
  });
  const adjusted = totals.flatMap(total => {
    const components = [...new Set(total.entryIndexes)];
    // Never silently accept a total whose source indexes are invalid.
    if (components.some(index => !Number.isInteger(index) || index < 0 || index >= entries.length)) {
      return [{ ...total, entryIndexes: [-1] }];
    }
    const included = components.filter(index => indexes.has(index));
    if (!included.length) return [];
    const excluded = components.filter(index => !indexes.has(index));
    const amount = Number(excluded.reduce((sum, index) => sum - BigInt(entries[index].balance), BigInt(total.amount)));
    if (!Number.isSafeInteger(amount)) throw new Error('Invalid adjusted total');
    return [{ ...total, amount, entryIndexes: included.map(index => indexes.get(index)) }];
  });
  return { entries: kept, totals: adjusted, ignoredCount: entries.length - kept.length };
}

export function applyBalanceCorrections(entries, corrections) {
  if (corrections === undefined) return entries;
  if (!Array.isArray(corrections) || corrections.length !== entries.length) {
    throw new Error('Invalid balance corrections');
  }
  return entries.map((entry, index) => {
    const balance = corrections[index];
    if (balance === null) return entry;
    if (!Number.isSafeInteger(balance) ||
        (Number.isSafeInteger(entry.balance) && entry.currency === 'KRW' && entry.verification !== 'review')) {
      throw new Error('Invalid balance correction');
    }
    return { ...entry, balance, currency: 'KRW', uncertain: true,
      ...(entry.verification ? { verification: 'manual' } : {}) };
  });
}

export function reviewAssetImport(accounts, entries, statements = []) {
  const accountById = new Map();
  const normalize = (value) =>
    value.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");

  for (const account of accounts) {
    if (accountById.has(account.id) || !Number.isSafeInteger(account.balance)) {
      throw new Error("Invalid account snapshot");
    }
    accountById.set(account.id, account);
  }

  const issues = [];
  const accepted = new Map();
  const conflictingIds = new Set();
  for (const entry of entries) {
    const label = normalize(entry.label);
    const candidates = accounts.filter((account) =>
      [account.label, ...(account.aliases ?? [])].some((name) => normalize(name) === label),
    );
    const confirmed = entry.confirmedAccountId !== undefined;
    const account = confirmed
      ? accountById.get(entry.confirmedAccountId)
      : candidates.length === 1 ? candidates[0] : undefined;
    if (!account || (entry.verification && !['verified', 'manual'].includes(entry.verification)) ||
        (entry.uncertain && !confirmed) || entry.currency !== "KRW" ||
        !Number.isSafeInteger(entry.balance)) {
      issues.push({ type: "review", entryId: entry.id });
      continue;
    }

    const prior = accepted.get(account.id);
    if (prior && prior.balance !== entry.balance) {
      conflictingIds.add(account.id);
      issues.push({ type: "conflicting_balance", accountId: account.id, entryId: entry.id });
      continue;
    }
    accepted.set(account.id, prior ?? entry);
  }

  for (const id of conflictingIds) accepted.delete(id);

  const balances = accounts.map((account) => ({
    id: account.id,
    priorBalance: account.balance,
    balance: accepted.get(account.id)?.balance ?? account.balance,
    fromImage: accepted.has(account.id),
  }));

  const sum = (amounts) => {
    const total = amounts.reduce((result, amount) => result + BigInt(amount), 0n);
    const number = Number(total);
    if (!Number.isSafeInteger(number)) throw new Error("Balance total outside safe range");
    return number;
  };
  const byId = new Map(balances.map((item) => [item.id, item]));

  for (const statement of statements) {
    const ids = [...new Set(statement.accountIds)];
    if (!ids.length || !ids.every((id) => accepted.has(id)) ||
        !Number.isSafeInteger(statement.total) ||
        sum(ids.map((id) => byId.get(id).balance)) !== statement.total) {
      issues.push({ type: "statement_total", statementId: statement.id });
    }
  }

  return {
    balances,
    issues,
    matchedCount: accepted.size,
    previousTotal: sum(balances.map((account) => account.priorBalance)),
    proposedTotal: sum(balances.map((account) => account.balance)),
    readyForApproval: issues.length === 0 && accepted.size > 0,
  };
}
