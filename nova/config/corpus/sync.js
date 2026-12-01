const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');

const { getCorpusProfile } = require('./profiles');
const { extractCbaPayIndexFromPage, buildCbaPayIndex } = require('./cba-pay-index');

function parseArgs(argv, profile, normalizeUrl) {
  const args = argv.slice(2);
  const options = {
    startUrls: [...profile.startUrls],
    outputDir: profile.outputDir,
    maxPages: profile.defaultMaxPages,
    chunkWords: profile.defaultChunkWords,
    chunkOverlap: profile.defaultChunkOverlap,
    timeoutMs: profile.defaultTimeoutMs,
    retryCount: profile.defaultRetryCount,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--start-url' && args[i + 1]) {
      options.startUrls.push(args[++i]);
      continue;
    }
    if (arg.startsWith('--start-url=')) {
      options.startUrls.push(arg.split('=')[1]);
      continue;
    }

    if (arg === '--output-dir' && args[i + 1]) {
      options.outputDir = path.resolve(args[++i]);
      continue;
    }
    if (arg.startsWith('--output-dir=')) {
      options.outputDir = path.resolve(arg.split('=')[1]);
      continue;
    }

    if (arg === '--max-pages' && args[i + 1]) {
      options.maxPages = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--max-pages=')) {
      options.maxPages = Number(arg.split('=')[1]);
      continue;
    }

    if (arg === '--chunk-words' && args[i + 1]) {
      options.chunkWords = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--chunk-words=')) {
      options.chunkWords = Number(arg.split('=')[1]);
      continue;
    }

    if (arg === '--chunk-overlap' && args[i + 1]) {
      options.chunkOverlap = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--chunk-overlap=')) {
      options.chunkOverlap = Number(arg.split('=')[1]);
      continue;
    }

    if (arg === '--timeout-ms' && args[i + 1]) {
      options.timeoutMs = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--timeout-ms=')) {
      options.timeoutMs = Number(arg.split('=')[1]);
      continue;
    }

    if (arg === '--retry-count' && args[i + 1]) {
      options.retryCount = Number(args[++i]);
      continue;
    }
    if (arg.startsWith('--retry-count=')) {
      options.retryCount = Number(arg.split('=')[1]);
      continue;
    }
  }

  if (!Number.isFinite(options.maxPages) || options.maxPages <= 0) {
    throw new Error('--max-pages must be a positive number');
  }

  if (!Number.isFinite(options.chunkWords) || options.chunkWords <= 0) {
    throw new Error('--chunk-words must be a positive number');
  }

  if (!Number.isFinite(options.chunkOverlap) || options.chunkOverlap < 0) {
    throw new Error('--chunk-overlap must be zero or a positive number');
  }

  if (options.chunkOverlap >= options.chunkWords) {
    throw new Error('--chunk-overlap must be lower than --chunk-words');
  }

  options.startUrls = [
    ...new Set(options.startUrls.map((url) => normalizeUrl(url)).filter(Boolean)),
  ];
  if (options.startUrls.length === 0) {
    throw new Error('No valid start URLs provided');
  }

  return options;
}

function sha1(input) {
  return crypto.createHash('sha1').update(input).digest('hex');
}

function normalizeWhitespace(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeInlineWhitespace(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeTextBlock(value) {
  const lines = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => normalizeInlineWhitespace(line));

  const compacted = [];
  for (const line of lines) {
    if (line === '' && (compacted.length === 0 || compacted[compacted.length - 1] === '')) {
      continue;
    }
    compacted.push(line);
  }

  while (compacted.length > 0 && compacted[compacted.length - 1] === '') {
    compacted.pop();
  }

  return compacted.join('\n').trim();
}

function decodeEntities(input) {
  return input
    .replace(/&#(\d+);/g, (_, dec) => {
      const codePoint = Number(dec);
      if (!Number.isFinite(codePoint)) {
        return _;
      }
      return String.fromCodePoint(codePoint);
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const codePoint = Number.parseInt(hex, 16);
      if (!Number.isFinite(codePoint)) {
        return _;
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

function sanitizeMarkdown(value) {
  return value.replace(/```/g, '```\\`');
}

function stripHtmlTags(input) {
  return input.replace(/<[^>]+>/g, ' ');
}

function normalizeCellContent(cellHtml) {
  const normalized = cellHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/li>/gi, '; ')
    .replace(/<li\b[^>]*>/gi, '');

  return normalizeInlineWhitespace(stripHtmlTags(decodeEntities(normalized)));
}

function convertTablesToText(html) {
  return html.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (tableHtml) => {
    const captionMatch = tableHtml.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i);
    const caption = captionMatch?.[1] ? normalizeCellContent(captionMatch[1]) : '';

    const rows = [];
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableHtml)) != null) {
      const rowHtml = rowMatch[1];
      const cells = [];
      const cellRegex = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowHtml)) != null) {
        const cellText = normalizeCellContent(cellMatch[1]);
        if (cellText !== '') {
          cells.push(cellText);
        } else {
          cells.push(' ');
        }
      }

      if (cells.length > 0) {
        rows.push(cells.join(' | '));
      }
    }

    if (rows.length === 0) {
      return normalizeInlineWhitespace(stripHtmlTags(decodeEntities(tableHtml)));
    }

    return [caption ? `Table: ${caption}` : 'Table:', ...rows].join('\n');
  });
}

function pathMatchesPrefix(pathname, prefix) {
  const pathLower = pathname.toLowerCase();
  const prefixLower = prefix.toLowerCase();

  if (pathLower.startsWith(prefixLower)) {
    return true;
  }

  const trimmedPrefix = prefixLower.endsWith('/') ? prefixLower.slice(0, -1) : prefixLower;
  if (trimmedPrefix === '') {
    return false;
  }

  return (
    pathLower === trimmedPrefix ||
    pathLower.startsWith(`${trimmedPrefix}/`) ||
    pathLower.startsWith(`${trimmedPrefix}.`) ||
    pathLower.startsWith(`${trimmedPrefix}-`)
  );
}

function looksLikeCorpusUrl(urlObject, profile) {
  if (!urlObject) {
    return false;
  }

  if (urlObject.protocol !== 'https:' && urlObject.protocol !== 'http:') {
    return false;
  }

  const host = urlObject.hostname.toLowerCase();
  const allowedHosts = new Set(profile.allowedHosts.map((item) => item.toLowerCase()));
  if (!allowedHosts.has(host)) {
    return false;
  }

  const pathAllowed = profile.allowedPathPrefixes.some((prefix) =>
    pathMatchesPrefix(urlObject.pathname, prefix),
  );
  if (!pathAllowed) {
    return false;
  }

  const lowerPath = urlObject.pathname.toLowerCase();
  for (const pattern of profile.blockedPathPatterns) {
    if (pattern.test(lowerPath)) {
      return false;
    }
  }

  for (const ext of profile.blockedExtensions) {
    if (lowerPath.endsWith(ext)) {
      return false;
    }
  }

  return true;
}

function normalizeCorpusUrl(rawUrl, profile, baseUrl) {
  try {
    const url = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
    if (!looksLikeCorpusUrl(url, profile)) {
      return null;
    }

    url.hash = '';

    for (const [key, value] of [...url.searchParams.entries()]) {
      if (key.startsWith('amp;')) {
        url.searchParams.delete(key);
        const cleanedKey = key.slice(4);
        if (cleanedKey !== '') {
          url.searchParams.append(cleanedKey, value);
        }
      }
    }

    for (const key of profile.trackingQueryParams) {
      url.searchParams.delete(key);
    }

    const queryRule = profile.preserveOnlyQueryParamsForPaths.find((rule) =>
      rule.pattern.test(url.pathname),
    );
    if (queryRule) {
      const keepKeys = new Set(queryRule.keys || []);
      for (const [key] of [...url.searchParams.entries()]) {
        if (!keepKeys.has(key)) {
          url.searchParams.delete(key);
        }
      }
    }

    url.searchParams.sort();

    return url.toString();
  } catch (_error) {
    return null;
  }
}

function detectLanguage(url, html) {
  const urlLower = url.toLowerCase();
  if (
    urlLower.includes('-fra.') ||
    urlLower.includes('/fra/') ||
    urlLower.includes('/fr/') ||
    urlLower.includes('/fr-')
  ) {
    return 'fr';
  }
  if (
    urlLower.includes('-eng.') ||
    urlLower.includes('/eng/') ||
    urlLower.includes('/en/') ||
    urlLower.includes('/en-')
  ) {
    return 'en';
  }

  const langMatch = html.match(/<html[^>]*\slang=["']([^"']+)["']/i);
  if (langMatch?.[1]) {
    const lang = langMatch[1].toLowerCase();
    if (lang.startsWith('fr')) {
      return 'fr';
    }
    if (lang.startsWith('en')) {
      return 'en';
    }
  }

  return 'unknown';
}

function extractTitle(html, fallbackUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!titleMatch?.[1]) {
    return fallbackUrl;
  }

  return normalizeWhitespace(stripHtmlTags(decodeEntities(titleMatch[1])));
}

function removeHtmlNoise(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--([\s\S]*?)-->/g, ' ');
}

function extractMainHtml(html) {
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch?.[1]) {
    return mainMatch[1];
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch?.[1]) {
    return bodyMatch[1];
  }

  return html;
}

function htmlToText(html) {
  const withoutNoise = removeHtmlNoise(decodeEntities(html));
  const withTableText = convertTablesToText(withoutNoise);
  const cleaned = withTableText
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(
      /<\/?(br|p|div|h1|h2|h3|h4|h5|h6|section|article|ul|ol|thead|tbody|tfoot|dt|dd|blockquote)[^>]*>/gi,
      '\n',
    )
    .replace(/<[^>]+>/g, ' ');

  return normalizeTextBlock(cleaned);
}

function isSupportedCorpusHref(href) {
  if (href === '' || href.startsWith('#')) {
    return false;
  }

  try {
    const parsed = new URL(href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (_error) {
    return !/^[a-z][a-z0-9+.-]*:/i.test(href);
  }
}

function extractLinks(html, pageUrl, normalizeUrl) {
  const links = [];
  const regex = /href\s*=\s*(["'])(.*?)\1/gi;

  let match;
  while ((match = regex.exec(html)) != null) {
    const href = decodeEntities((match[2] || '').trim());
    if (!isSupportedCorpusHref(href)) {
      continue;
    }

    const normalized = normalizeUrl(href, pageUrl);
    if (normalized) {
      links.push(normalized);
    }
  }

  return [...new Set(links)];
}

function chunkText(text, chunkWords, chunkOverlap, minChunkWords) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [];
  }

  if (words.length <= chunkWords) {
    return [words.join(' ')];
  }

  const chunks = [];
  const stride = chunkWords - chunkOverlap;

  for (let start = 0; start < words.length; start += stride) {
    const end = Math.min(start + chunkWords, words.length);
    const chunkWordsSlice = words.slice(start, end);
    if (chunkWordsSlice.length < minChunkWords && chunks.length > 0) {
      break;
    }
    chunks.push(chunkWordsSlice.join(' '));
    if (end >= words.length) {
      break;
    }
  }

  return chunks;
}

async function fetchPage(url, timeoutMs, retryCount, userAgent) {
  let lastError;
  for (let attempt = 0; attempt <= retryCount; attempt++) {
    try {
      const response = await axios.get(url, {
        timeout: timeoutMs,
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/html,application/xhtml+xml',
        },
        responseType: 'text',
      });

      if (typeof response.data !== 'string') {
        throw new Error(`Unexpected response type for ${url}`);
      }

      return response.data;
    } catch (error) {
      lastError = error;
      if (attempt < retryCount) {
        const backoffMs = 500 * (attempt + 1);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }

  throw lastError;
}

function writeChunkFile(corpusDir, chunkRecord) {
  const filename = `${chunkRecord.chunkId}.txt`;
  const filePath = path.join(corpusDir, filename);

  const plainText = [
    `Title: ${sanitizeMarkdown(chunkRecord.title)}`,
    '',
    `Source URL: ${chunkRecord.url}`,
    `Language: ${chunkRecord.language}`,
    `Chunk: ${chunkRecord.chunkIndex + 1}/${chunkRecord.totalChunks}`,
    '',
    sanitizeMarkdown(chunkRecord.content),
    '',
  ].join('\n');

  fs.writeFileSync(filePath, plainText, 'utf8');

  return {
    ...chunkRecord,
    filename,
    relativePath: path.join('corpus', filename),
    bytes: Buffer.byteLength(plainText),
  };
}

function ensureCleanDir(dirPath) {
  fs.rmSync(dirPath, { recursive: true, force: true });
  fs.mkdirSync(dirPath, { recursive: true });
}

async function runCorpusSync(profileKey, argv = process.argv) {
  const profile = getCorpusProfile(profileKey);
  const normalizeUrl = (rawUrl, baseUrl) => normalizeCorpusUrl(rawUrl, profile, baseUrl);
  const options = parseArgs(argv, profile, normalizeUrl);
  const outputDir = options.outputDir;
  const corpusDir = path.join(outputDir, 'corpus');

  ensureCleanDir(corpusDir);

  const queue = [...options.startUrls];
  const visited = new Set();
  const chunkRecords = [];
  const pageRecords = [];
  const failures = [];
  const payIndexPages = [];
  const payIndexRates = [];

  console.log(`[${profile.logPrefix}-sync] Start URLs: ${options.startUrls.length}`);
  console.log(`[${profile.logPrefix}-sync] Max pages: ${options.maxPages}`);
  console.log(`[${profile.logPrefix}-sync] Output: ${outputDir}`);

  while (queue.length > 0 && visited.size < options.maxPages) {
    const url = queue.shift();
    if (!url || visited.has(url)) {
      continue;
    }

    visited.add(url);
    console.log(`[${profile.logPrefix}-sync] Crawling ${visited.size}/${options.maxPages}: ${url}`);

    try {
      const html = await fetchPage(
        url,
        options.timeoutMs,
        options.retryCount,
        profile.crawlerUserAgent,
      );
      const title = extractTitle(html, url);
      const language = detectLanguage(url, html);
      const mainHtml = extractMainHtml(html);
      const text = htmlToText(mainHtml);
      const links = extractLinks(html, url, normalizeUrl);

      if (profile.key === 'cba') {
        const payExtract = extractCbaPayIndexFromPage({
          html: mainHtml,
          url,
          title,
          language,
        });
        payIndexPages.push(payExtract.pageMetadata);
        if (payExtract.payRates.length > 0) {
          payIndexRates.push(...payExtract.payRates);
        }
      }

      links.forEach((link) => {
        if (!visited.has(link) && !queue.includes(link)) {
          queue.push(link);
        }
      });

      if (!text) {
        failures.push({ url, reason: 'No extractable text content' });
        continue;
      }

      const chunks = chunkText(
        text,
        options.chunkWords,
        options.chunkOverlap,
        profile.minChunkWords,
      );
      if (chunks.length === 0) {
        failures.push({ url, reason: 'Text extraction returned no chunks' });
        continue;
      }

      const pageId = sha1(url).slice(0, 16);
      const pageChunkRecords = chunks.map((content, index) => {
        const chunkSlot = String(index).padStart(4, '0');
        const chunkId = `${pageId}_${chunkSlot}`;
        const checksum = sha1(content);

        return {
          chunkId,
          pageId,
          chunkIndex: index,
          totalChunks: chunks.length,
          checksum,
          wordCount: content.split(/\s+/).filter(Boolean).length,
          url,
          title,
          language,
          content,
        };
      });

      const writtenChunks = pageChunkRecords.map((chunk) => writeChunkFile(corpusDir, chunk));
      chunkRecords.push(...writtenChunks);

      pageRecords.push({
        pageId,
        url,
        title,
        language,
        checksum: sha1(text),
        chunkCount: writtenChunks.length,
      });
    } catch (error) {
      failures.push({
        url,
        reason: error?.message || 'Unknown fetch error',
      });
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    profile: profile.key,
    sourceHost: profile.sourceHost,
    scope: profile.manifestScope,
    startUrls: options.startUrls,
    crawl: {
      maxPages: options.maxPages,
      visitedPages: visited.size,
      successfulPages: pageRecords.length,
      failedPages: failures.length,
    },
    chunking: {
      chunkWords: options.chunkWords,
      chunkOverlap: options.chunkOverlap,
      totalChunks: chunkRecords.length,
    },
    pages: pageRecords,
    chunks: chunkRecords.map((chunk) => ({
      chunkId: chunk.chunkId,
      pageId: chunk.pageId,
      chunkIndex: chunk.chunkIndex,
      totalChunks: chunk.totalChunks,
      checksum: chunk.checksum,
      wordCount: chunk.wordCount,
      url: chunk.url,
      title: chunk.title,
      language: chunk.language,
      filename: chunk.filename,
      relativePath: chunk.relativePath,
      bytes: chunk.bytes,
    })),
    failures,
  };

  fs.mkdirSync(outputDir, { recursive: true });
  const manifestPath = path.join(outputDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  let payIndexPath;
  if (profile.key === 'cba') {
    payIndexPath = path.join(outputDir, 'pay-rates.json');
    const payIndex = buildCbaPayIndex({
      pages: payIndexPages,
      payRates: payIndexRates,
    });
    fs.writeFileSync(payIndexPath, JSON.stringify(payIndex, null, 2), 'utf8');
    console.log(
      `[${profile.logPrefix}-sync] Pay index: ${payIndexPath} (classifications=${payIndex.totals.classifications}, rates=${payIndex.totals.payRates})`,
    );
  }

  console.log(
    `[${profile.logPrefix}-sync] Done. Pages: ${pageRecords.length}, chunks: ${chunkRecords.length}, failures: ${failures.length}`,
  );
  console.log(`[${profile.logPrefix}-sync] Manifest: ${manifestPath}`);

  return {
    profile,
    manifestPath,
    payIndexPath,
    pageCount: pageRecords.length,
    chunkCount: chunkRecords.length,
    failureCount: failures.length,
  };
}

module.exports = {
  runCorpusSync,
};
