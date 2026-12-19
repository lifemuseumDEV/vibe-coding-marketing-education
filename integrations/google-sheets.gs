function doPost(e) {
  const settings = PropertiesService.getScriptProperties();
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch {
    return jsonResponse(false);
  }
  const secret = settings.getProperty('SHEETS_TRACKING_SECRET');
  if (!secret || request?.secret !== secret || !request.data) return jsonResponse(false);

  const columns = [
    'event', 'visitorId', 'visitId', 'gameRunId', 'bread', 'score',
    'caught', 'adId', 'shareCode', 'referredBy', 'method',
  ];
  const sheetId = settings.getProperty('SPREADSHEET_ID');
  if (!sheetId) return jsonResponse(false);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return jsonResponse(false);
  try {
    const book = SpreadsheetApp.openById(sheetId);
    const sheet = book.getSheetByName('이벤트') || book.insertSheet('이벤트');
    if (sheet.getLastRow() === 0) sheet.appendRow(['receivedAt', ...columns]);
    sheet.appendRow([new Date(), ...columns.map((name) => {
      const value = request.data[name];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      return typeof value === 'string' && /^[\w-]{1,64}$/.test(value) ? value : '';
    })]);
    SpreadsheetApp.flush();
    return jsonResponse(true);
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(ok) {
  return ContentService.createTextOutput(JSON.stringify({ ok }))
    .setMimeType(ContentService.MimeType.JSON);
}
