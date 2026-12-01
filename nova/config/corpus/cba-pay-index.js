const path = require('path');

function normalizeInlineWhitespace(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function decodeEntities(input) {
  return String(input)
    .replace(/&#(\d+);/g, (match, dec) => {
      const codePoint = Number(dec);
      if (!Number.isFinite(codePoint)) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
      const codePoint = Number.parseInt(hex, 16);
      if (!Number.isFinite(codePoint)) {
        return match;
      }
      return String.fromCodePoint(codePoint);
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripHtmlTags(input = '') {
  return String(input).replace(/<[^>]+>/g, ' ');
}

function normalizeCellContent(cellHtml) {
  const normalized = String(cellHtml)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/li>/gi, '; ')
    .replace(/<li\b[^>]*>/gi, '');
  return normalizeInlineWhitespace(stripHtmlTags(decodeEntities(normalized)));
}

function normalizeAlias(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isSupportedUrlProtocol(protocol) {
  return protocol === 'https:' || protocol === 'http:';
}

function normalizeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!isSupportedUrlProtocol(parsed.protocol)) {
      return '';
    }
    parsed.hash = '';
    parsed.search = '';
    return parsed.toString();
  } catch (_error) {
    return '';
  }
}

function normalizeClassificationToken(value) {
  if (!value) {
    return null;
  }

  const source = String(value).toUpperCase();
  const hyphenMatch = source.match(/\b([A-Z]{1,6})\s*[- ]\s*(\d{1,2})\b/);
  if (hyphenMatch) {
    return `${hyphenMatch[1]}-${hyphenMatch[2].padStart(2, '0')}`;
  }

  const compactMatch = source.match(/\b([A-Z]{1,6})(\d{2})\b/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}`;
  }

  return null;
}

function parseAmount(value) {
  if (!value) {
    return null;
  }

  const normalized = normalizeInlineWhitespace(value).toLowerCase();
  if (
    normalized === '' ||
    normalized.includes('not applicable') ||
    normalized.includes('non applicable') ||
    normalized === 'n/a'
  ) {
    return null;
  }

  const numericMatch = normalized.match(/\d[\d,\s]*/);
  if (!numericMatch) {
    return null;
  }

  const compactNumber = numericMatch[0].replace(/[,\s]/g, '');
  if (!/^\d+$/.test(compactNumber)) {
    return null;
  }

  const amount = Number(compactNumber);
  if (!Number.isFinite(amount)) {
    return null;
  }

  return amount;
}

function extractYear(value) {
  const match = String(value).match(/\b(20\d{2})\b/);
  if (!match?.[1]) {
    return null;
  }
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function extractAgreementMetadata({ url, title }) {
  const cleanTitle = normalizeInlineWhitespace(
    String(title || '').replace(/\s*-\s*Canada\.ca$/i, ''),
  );
  const codeMatch = cleanTitle.match(/\(([A-Z]{1,8})\)/i);
  const agreementCode = codeMatch?.[1] ? codeMatch[1].toUpperCase() : null;
  const agreementName = cleanTitle
    ? normalizeInlineWhitespace(cleanTitle.replace(/\([^)]+\)/g, '').replace(/^\s*[-:]\s*/, ''))
    : null;

  const aliases = new Set();
  if (agreementCode) {
    aliases.add(agreementCode);
  }
  if (agreementName) {
    aliases.add(agreementName);
  }
  if (agreementName && agreementCode) {
    aliases.add(`${agreementName} (${agreementCode})`);
  }

  try {
    const parsed = new URL(url);
    const slug = path.basename(parsed.pathname, '.html');
    if (slug) {
      aliases.add(slug);
    }
  } catch (_error) {
    // Ignore malformed URLs; metadata fallback still works.
  }

  return {
    url: normalizeUrl(url),
    title,
    agreementCode,
    agreementName,
    aliases: [...aliases].filter(Boolean),
  };
}

function extractTablesFromHtml(html) {
  const tables = [];
  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tableMatch;
  let tableOrder = 0;

  while ((tableMatch = tableRegex.exec(html)) != null) {
    const tableHtml = tableMatch[0];
    const captionMatch = tableHtml.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i);
    const caption = captionMatch?.[1] ? normalizeCellContent(captionMatch[1]) : '';

    const contextBeforeHtml = html.slice(Math.max(0, tableMatch.index - 900), tableMatch.index);
    const contextBefore = normalizeInlineWhitespace(
      stripHtmlTags(decodeEntities(contextBeforeHtml)),
    );

    const rows = [];
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableHtml)) != null) {
      const rowHtml = rowMatch[1];
      const cells = [];
      const cellRegex = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowHtml)) != null) {
        cells.push(normalizeCellContent(cellMatch[1]));
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }

    tables.push({
      tableOrder,
      caption,
      contextBefore,
      rows,
    });
    tableOrder += 1;
  }

  return tables;
}

function detectTableClassification(table) {
  const candidates = [table.caption, table.contextBefore];
  for (const row of table.rows.slice(0, 4)) {
    candidates.push(row[0]);
    candidates.push(row.join(' '));
  }

  for (const candidate of candidates) {
    const classification = normalizeClassificationToken(candidate);
    if (classification) {
      return classification;
    }
  }

  return null;
}

function findStepHeaderRow(rows) {
  for (let index = 0; index < rows.length; index++) {
    const rowText = rows[index].join(' | ');
    const hasStep = /(?:step|echelon|échelon)\s*\d+/i.test(rowText);
    const hasDateLabel = /(effective date|date d['’]effet)/i.test(rowText);
    if (hasStep && hasDateLabel) {
      return index;
    }
  }

  for (let index = 0; index < rows.length; index++) {
    const rowText = rows[index].join(' | ');
    if ((rowText.match(/(?:step|echelon|échelon)\s*\d+/gi) || []).length >= 2) {
      return index;
    }
  }

  return -1;
}

function parseStepColumns(headerRow) {
  const steps = [];
  for (let index = 0; index < headerRow.length; index++) {
    const match = headerRow[index].match(/(?:step|echelon|échelon)\s*(\d{1,2})/i);
    if (!match?.[1]) {
      continue;
    }
    const step = Number(match[1]);
    if (!Number.isFinite(step)) {
      continue;
    }
    steps.push({ index, step });
  }
  return steps;
}

function isPayTable(table, classification) {
  if (!classification) {
    return false;
  }
  const summary = [
    table.caption,
    table.contextBefore,
    ...table.rows.slice(0, 3).map((row) => row.join(' ')),
  ]
    .join(' ')
    .toLowerCase();
  return /annual rates of pay|rates of pay|taux de rémunération|taux de remuneration/.test(summary);
}

function extractPayRatesFromTable(table, pageMetadata, language) {
  const classification = detectTableClassification(table);
  if (!isPayTable(table, classification)) {
    return [];
  }

  const headerRowIndex = findStepHeaderRow(table.rows);
  if (headerRowIndex < 0) {
    return [];
  }

  const stepColumns = parseStepColumns(table.rows[headerRowIndex]);
  if (stepColumns.length === 0) {
    return [];
  }

  const records = [];
  for (let rowIndex = headerRowIndex + 1; rowIndex < table.rows.length; rowIndex++) {
    const row = table.rows[rowIndex];
    const effectiveLabel = normalizeInlineWhitespace(row[0] || '');
    if (
      effectiveLabel === '' ||
      /^(table|tableau|pay notes|notes de rémunération|notes de remuneration|appendix|annexe|top of page)/i.test(
        effectiveLabel,
      )
    ) {
      continue;
    }

    let numericValues = 0;
    for (const stepColumn of stepColumns) {
      const rawValue = row[stepColumn.index] || '';
      const amount = parseAmount(rawValue);
      if (amount == null) {
        continue;
      }

      numericValues += 1;
      records.push({
        sourceUrl: pageMetadata.url,
        title: pageMetadata.title,
        language,
        agreementCode: pageMetadata.agreementCode || classification.split('-')[0],
        agreementName: pageMetadata.agreementName || null,
        classification,
        groupCode: classification.split('-')[0],
        step: stepColumn.step,
        amount,
        displayAmount: amount.toLocaleString('en-CA'),
        effectiveLabel,
        effectiveYear: extractYear(effectiveLabel),
        tableLabel: table.caption || `${classification}: rates of pay`,
        tableOrder: table.tableOrder,
        rowOrder: rowIndex - (headerRowIndex + 1),
      });
    }

    if (numericValues === 0) {
      continue;
    }
  }

  return records;
}

function buildPageSummaries({ pages, payRates }) {
  const classificationsByUrl = new Map();
  for (const rate of payRates) {
    const url = normalizeUrl(rate.sourceUrl);
    if (!url) {
      continue;
    }
    if (!classificationsByUrl.has(url)) {
      classificationsByUrl.set(url, new Set());
    }
    classificationsByUrl.get(url).add(rate.classification);
  }

  return pages.map((page) => {
    const classifications = [...(classificationsByUrl.get(page.url) || new Set())].sort();
    const aliases = [
      ...new Set(page.aliases.map((alias) => normalizeInlineWhitespace(alias)).filter(Boolean)),
    ];
    return {
      url: page.url,
      title: page.title,
      language: page.language,
      agreementCode: page.agreementCode,
      agreementName: page.agreementName,
      aliases,
      aliasesNormalized: aliases.map(normalizeAlias).filter(Boolean),
      classifications,
    };
  });
}

function deduplicatePayRates(payRates) {
  const seen = new Set();
  return payRates.filter((rate) => {
    const key = [
      rate.sourceUrl,
      rate.classification,
      rate.step,
      rate.effectiveLabel,
      rate.amount,
      rate.tableOrder,
      rate.rowOrder,
    ].join('|');
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function buildLookupMaps(pages, payRates) {
  const aliasMap = {};
  const classificationMap = {};

  for (const page of pages) {
    for (const alias of page.aliasesNormalized || []) {
      if (!aliasMap[alias]) {
        aliasMap[alias] = [];
      }
      aliasMap[alias].push(page.url);
    }
    if (page.agreementCode) {
      const normalizedCode = normalizeAlias(page.agreementCode);
      if (normalizedCode) {
        aliasMap[normalizedCode] = aliasMap[normalizedCode] || [];
        aliasMap[normalizedCode].push(page.url);
      }
    }
  }

  for (const [key, urls] of Object.entries(aliasMap)) {
    aliasMap[key] = [...new Set(urls)];
  }

  for (const rate of payRates) {
    if (!classificationMap[rate.classification]) {
      classificationMap[rate.classification] = [];
    }
    classificationMap[rate.classification].push(rate.sourceUrl);
  }

  for (const [key, urls] of Object.entries(classificationMap)) {
    classificationMap[key] = [...new Set(urls)];
  }

  return { aliasMap, classificationMap };
}

function extractCbaPayIndexFromPage({ html, url, title, language }) {
  const normalizedLanguage = String(language || 'unknown').toLowerCase();
  const pageMetadata = {
    ...extractAgreementMetadata({ url, title }),
    language: normalizedLanguage,
  };
  const tables = extractTablesFromHtml(html);
  const payRates = tables.flatMap((table) =>
    extractPayRatesFromTable(table, pageMetadata, normalizedLanguage),
  );
  return { pageMetadata, payRates };
}

function buildCbaPayIndex({ pages, payRates }) {
  const uniquePayRates = deduplicatePayRates(payRates);
  const pageSummaries = buildPageSummaries({ pages, payRates: uniquePayRates });
  const { aliasMap, classificationMap } = buildLookupMaps(pageSummaries, uniquePayRates);

  return {
    generatedAt: new Date().toISOString(),
    schemaVersion: 1,
    profile: 'cba',
    pages: pageSummaries,
    payRates: uniquePayRates,
    lookups: {
      aliasMap,
      classificationMap,
    },
    totals: {
      pages: pageSummaries.length,
      payRates: uniquePayRates.length,
      classifications: Object.keys(classificationMap).length,
    },
  };
}

module.exports = {
  buildCbaPayIndex,
  extractCbaPayIndexFromPage,
  normalizeAlias,
  normalizeClassificationToken,
  normalizeUrl,
};
