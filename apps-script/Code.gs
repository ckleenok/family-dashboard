const ASSET_SPREADSHEET_ID = '1HM_Jxv6zQzr-O5Spt06uq2HTyX1yFTVju2jzVjneL5M';
const ASSET_TAB = '계좌현황(25~)';
const ASSET_WIDTH = 51;
// Columns exposed to image-import reconciliation. Formula cells are always excluded.
const ACCOUNT_COLUMNS = [2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,21,22,23,27,28];

function doPost(event) {
  const reply = (value) => ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
  let request;
  try {
    request = verifyImportRequest_(event.postData.contents);
  } catch (_) {
    return reply({ok: false, error: 'unauthorized'});
  }
  try {
    if (request.action === 'snapshot') {
      const state = assetSnapshot_();
      return reply({ok: true, revision: state.revision, accounts: state.accounts});
    }
    if (request.action === 'append') {
      return reply({ok: true, row: appendAssetSnapshot_(request)});
    }
    return reply({ok: false, error: 'unsupported_action'});
  } catch (_) {
    return reply({ok: false, error: 'sheet_operation_rejected'});
  }
}

function verifyImportRequest_(body) {
  if (typeof body !== 'string' || body.length > 16000) throw new Error('Invalid request');
  const {payload, signature} = JSON.parse(body);
  const secret = PropertiesService.getScriptProperties().getProperty('ASSET_IMPORT_SECRET');
  if (!secret || secret.length < 32 || typeof payload !== 'string' ||
      typeof signature !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
    throw new Error('Invalid signature');
  }
  const expected = Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(payload, secret),
  ).replace(/=+$/, '');
  let differences = 0;
  for (let i = 0; i < expected.length; i++) {
    differences |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  if (differences) throw new Error('Invalid signature');
  const request = JSON.parse(payload);
  if (!Number.isSafeInteger(request.issuedAt) || Math.abs(Date.now() - request.issuedAt) > 60000) {
    throw new Error('Expired request');
  }
  return request;
}

function assetSnapshot_() {
  const spreadsheet = SpreadsheetApp.openById(ASSET_SPREADSHEET_ID);
  const sheet = spreadsheet.getSheetByName(ASSET_TAB);
  if (!sheet || sheet.getSheetId() !== 462380555 || sheet.getRange('A1').getValue() !== '날짜') {
    throw new Error('Unexpected asset sheet');
  }
  const end = sheet.getLastRow();
  const dates = sheet.getRange(2, 1, end - 1, 1).getDisplayValues();
  const row = dates.findLastIndex(([value]) => value.trim() !== '') + 2;
  if (row < 2) throw new Error('Missing asset history');
  const previous = sheet.getRange(row, 1, 1, ASSET_WIDTH);
  const [values] = previous.getValues();
  const [formulas] = previous.getFormulas();
  if (!formulas[38]) throw new Error('Missing net-worth formula');
  const [headers] = sheet.getRange(1, 1, 1, ASSET_WIDTH).getDisplayValues();
  const accounts = ACCOUNT_COLUMNS.flatMap((id) => {
    const index = id - 1;
    const balance = values[index];
    return !formulas[index] && headers[index] && Number.isSafeInteger(balance)
      ? [{id, label: headers[index], balance}] : [];
  });
  const revision = Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify([row, headers, formulas, values]),
  ));
  return {sheet, row, previous, formulas, accounts, revision};
}

function appendAssetSnapshot_(request) {
  if (!Array.isArray(request.updates) || !request.updates.length ||
      request.updates.length > ACCOUNT_COLUMNS.length) {
    throw new Error('Missing account updates');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const state = assetSnapshot_();
    const writable = new Set(state.accounts.map(({id}) => id));
    const updates = new Map();
    if (state.revision !== request.revision) throw new Error('Review expired');
    for (const {id, balance} of request.updates) {
      if (!writable.has(id) || updates.has(id) || !Number.isSafeInteger(balance)) {
        throw new Error('Invalid account update');
      }
      updates.set(id, balance);
    }

    const row = state.row + 1;
    const target = state.sheet.getRange(row, 1, 1, ASSET_WIDTH);
    if (!target.isBlank() || target.isPartOfMerge()) throw new Error('Target row is occupied');
    const date = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd').split('-').map(Number);
    const serial = (Date.UTC(date[0], date[1] - 1, date[2]) - Date.UTC(1899, 11, 30)) / 86400000;
    // Sheets translates relative references during copy. Preserve the translated formulas
    // and make all approved balance changes together in a single values write.
    state.previous.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_NORMAL, false);
    try {
      const [rowValues] = target.getValues();
      const [formulas] = target.getFormulas();
      const cells = rowValues.map((value, index) => {
        if (index === 0) return serial;
        if (formulas[index]) return formulas[index];
        if (updates.has(index + 1)) return updates.get(index + 1);
        return typeof value === 'string' && value.startsWith('=') ? "'" + value : value;
      });
      if (!target.getCell(1, 39).getFormula()) throw new Error('Missing copied formula');
      target.setValues([cells]);
      SpreadsheetApp.flush();
    } catch (error) {
      target.clearContent();
      SpreadsheetApp.flush();
      throw error;
    }
    return row;
  } finally {
    lock.releaseLock();
  }
}
