#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const args = new Set(process.argv.slice(2));
const live = args.has('--live');

const MIME_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  json: 'application/json',
  py: 'text/x-python',
};

const RESPONSE_INCLUDE = ['code_interpreter_call.outputs'];
const EXPECTED_OUTPUTS = ['docx', 'xlsx', 'pptx'];
const GENERATED_NAME_PREFIX = 'nova-fidelity';
const GENERATED_FILENAMES = [
  `${GENERATED_NAME_PREFIX}-report.docx`,
  `${GENERATED_NAME_PREFIX}-metrics.xlsx`,
  `${GENERATED_NAME_PREFIX}-briefing.pptx`,
  `${GENERATED_NAME_PREFIX}-manifest.json`,
];
const UPLOAD_EXPIRY_SECONDS = 60 * 60;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTimestamp(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

function u16(value) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function u32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
}

function asBuffer(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { time, day } = dosTimestamp();

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = asBuffer(entry.data);
    const crc = crc32(data);
    const localHeader = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(time),
      u16(day),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
    ]);

    localParts.push(localHeader, data);
    centralParts.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0),
        u16(0),
        u16(time),
        u16(day),
        u32(crc),
        u32(data.length),
        u32(data.length),
        u16(name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      ]),
    );
    offset += localHeader.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDirectory.length),
    u32(offset),
    u16(0),
  ]);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

function xml(strings, ...values) {
  return strings.reduce((result, part, index) => result + part + (values[index] ?? ''), '');
}

function createDocx() {
  return createZip([
    {
      name: '[Content_Types].xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    },
    {
      name: 'word/document.xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>TBS Nova Report Template</w:t></w:r></w:p>
    <w:p><w:r><w:t>Classification: Unclassified</w:t></w:r></w:p>
    <w:p><w:r><w:t>{{title}}</w:t></w:r></w:p>
    <w:p><w:r><w:t>{{executive_summary}}</w:t></w:r></w:p>
    <w:p><w:r><w:t>{{official_gc_sources}}</w:t></w:r></w:p>
  </w:body>
</w:document>`,
    },
  ]);
}

function createXlsx() {
  return createZip([
    {
      name: '[Content_Types].xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="TBS Summary" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>TBS Nova Metrics Template</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>{{metric}}</t></is></c><c r="B2" t="inlineStr"><is><t>{{value}}</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Classification</t></is></c><c r="B3" t="inlineStr"><is><t>Unclassified</t></is></c></row>
  </sheetData>
</worksheet>`,
    },
  ]);
}

function createPptx() {
  return createZip([
    {
      name: '[Content_Types].xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
    },
    {
      name: 'ppt/_rels/presentation.xml.rels',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`,
    },
    {
      name: 'ppt/presentation.xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>`,
    },
    {
      name: 'ppt/slides/slide1.xml',
      data: xml`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>TBS Nova Briefing Template</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="Classification"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Classification: Unclassified</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>{{key_findings}}</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld>
</p:sld>`,
    },
  ]);
}

function createGeneratorScript() {
  return `from pathlib import Path
import html
import json
import zipfile

BASE = Path('/mnt/data')
OUTPUTS = {
    'docx': BASE / 'nova-fidelity-report.docx',
    'xlsx': BASE / 'nova-fidelity-metrics.xlsx',
    'pptx': BASE / 'nova-fidelity-briefing.pptx',
    'manifest': BASE / 'nova-fidelity-manifest.json',
}

def first_match(suffix):
    matches = sorted(BASE.glob(f'*{suffix}'))
    if not matches:
        raise FileNotFoundError(f'Missing input file ending with {suffix}')
    return matches[0]

def xml_escape(value):
    return html.escape(str(value), quote=False)

def copy_zip_with_replacements(source, target, replacements):
    with zipfile.ZipFile(source, 'r') as zin:
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as zout:
            for info in zin.infolist():
                data = zin.read(info.filename)
                if info.filename.endswith('.xml'):
                    text = data.decode('utf-8')
                    for old, new in replacements.items():
                        text = text.replace(old, xml_escape(new))
                    data = text.encode('utf-8')
                zout.writestr(info, data)

def zip_text(path):
    parts = []
    with zipfile.ZipFile(path, 'r') as archive:
        for name in archive.namelist():
            if name.endswith('.xml'):
                parts.append(archive.read(name).decode('utf-8', errors='ignore'))
    return '\\n'.join(parts)

def check_office_file(path):
    text = zip_text(path)
    return {
        'bytes': path.stat().st_size,
        'valid_zip': bool(text),
        'contains_tbs_nova_title': 'TBS Nova' in text,
        'contains_unclassified': 'Unclassified' in text,
    }

spec_path = first_match('artifact-spec.json')
spec = json.loads(spec_path.read_text())
docx_template = first_match('tbs-report-template.docx')
xlsx_template = first_match('tbs-metrics-template.xlsx')
pptx_template = first_match('tbs-briefing-template.pptx')
logo_path = first_match('tbs-logo.png')

copy_zip_with_replacements(
    docx_template,
    OUTPUTS['docx'],
    {
        '{{title}}': spec['title'],
        '{{executive_summary}}': 'Unclassified summary generated in Azure Code Interpreter for Nova QA.',
        '{{official_gc_sources}}': spec['styleRules']['sourcePolicy'],
    },
)
copy_zip_with_replacements(
    xlsx_template,
    OUTPUTS['xlsx'],
    {
        '{{metric}}': 'Digital service adoption',
        '{{value}}': 'Unclassified QA fixture',
    },
)
copy_zip_with_replacements(
    pptx_template,
    OUTPUTS['pptx'],
    {
        '{{key_findings}}': 'Unclassified key findings generated from the synthetic Nova QA fixture.',
    },
)

manifest = {
    'input_files': {
        'docx_template': str(docx_template),
        'xlsx_template': str(xlsx_template),
        'pptx_template': str(pptx_template),
        'logo': str(logo_path),
        'spec': str(spec_path),
    },
    'artifacts': {
        OUTPUTS['docx'].name: {'status': 'generated', 'checks': check_office_file(OUTPUTS['docx'])},
        OUTPUTS['xlsx'].name: {'status': 'generated', 'checks': check_office_file(OUTPUTS['xlsx'])},
        OUTPUTS['pptx'].name: {'status': 'generated', 'checks': check_office_file(OUTPUTS['pptx'])},
    },
    'logo_asset': {'status': 'available', 'bytes': logo_path.stat().st_size},
    'limitations': ['Synthetic logo asset is uploaded and readable; this harness does not embed the PNG into the minimal OOXML fixture.'],
}
OUTPUTS['manifest'].write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print(json.dumps(manifest, indent=2))
`;
}

function writeFixtureFiles(outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
    'base64',
  );
  const spec = {
    classification: 'unclassified',
    title: 'Quarterly digital service adoption update',
    styleRules: {
      palette: ['#26374a', '#284162', '#af3c43'],
      footer: 'Treasury Board of Canada Secretariat',
      sourcePolicy: 'Prefer Official GC and Canadian public-sector sources when relevant.',
    },
    requestedOutputs: GENERATED_FILENAMES,
    fidelityChecks: [
      'Preserve the template titles and classification labels.',
      'Use the supplied logo asset when creating outputs if package support allows it.',
      'Create a short manifest that lists generated files and any fidelity limitations.',
    ],
  };

  const files = [
    { filename: 'tbs-report-template.docx', mime: MIME_TYPES.docx, data: createDocx() },
    { filename: 'tbs-metrics-template.xlsx', mime: MIME_TYPES.xlsx, data: createXlsx() },
    { filename: 'tbs-briefing-template.pptx', mime: MIME_TYPES.pptx, data: createPptx() },
    { filename: 'tbs-logo.png', mime: MIME_TYPES.png, data: tinyPng },
    {
      filename: 'artifact-spec.json',
      mime: MIME_TYPES.json,
      data: Buffer.from(JSON.stringify(spec, null, 2), 'utf8'),
    },
    {
      filename: 'artifact-generator.py',
      mime: MIME_TYPES.py,
      data: Buffer.from(createGeneratorScript(), 'utf8'),
    },
  ];

  for (const file of files) {
    fs.writeFileSync(path.join(outputDir, file.filename), file.data);
  }
  return files;
}

function getBaseURL() {
  const configured =
    process.env.AZURE_OPENAI_RESPONSES_BASE_URL ||
    process.env.AZURE_OPENAI_BASE_URL ||
    process.env.AZURE_OPENAI_ENDPOINT ||
    process.env.AZGPT54_BASEURL;

  if (!configured) {
    return null;
  }

  const trimmed = configured.replace(/\/+$/, '');
  return trimmed.endsWith('/openai/v1') ? trimmed : `${trimmed}/openai/v1`;
}

function getModelName() {
  return (
    process.env.AZURE_OPENAI_RESPONSES_MODEL ||
    process.env.AZURE_OPENAI_DEPLOYMENT ||
    process.env.AZURE_OPENAI_DEPLOYMENT_NAME ||
    process.env.AZGPT54_DEPLOYMENT ||
    process.env.AZGPT54_DEPLOY_NAME ||
    process.env.AZGPT54_DEPLY_NAME ||
    process.env.AZGPT54_MODEL ||
    null
  );
}

function getApiKey() {
  return process.env.AZURE_OPENAI_API_KEY || process.env.AZGPT54_APIKEY || null;
}

function buildInput(files) {
  const fileList = files
    .map((file) => `- ${file.filename}${file.id ? ` (${file.id})` : ''}`)
    .join('\n');
  const outputList = GENERATED_FILENAMES.map((filename) => `- ${filename}`).join('\n');
  return [
    {
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: [
            'This is a synthetic Unclassified Nova QA fixture. It contains no protected, secret, personal, or operational government information.',
            'Use the python tool with the uploaded TBS template bundle to generate one DOCX, one XLSX, and one PPTX artifact.',
            'Run the uploaded artifact-generator.py script exactly once. Do not write a replacement script unless artifact-generator.py fails.',
            'Preserve visible template titles, the Unclassified label, source-style rules, and confirm the supplied PNG logo asset is readable.',
            'Write exactly these generated files:',
            outputList,
            'If a package is unavailable or a fidelity requirement cannot be met, record the exact limitation in the manifest instead of claiming success.',
            'In the final answer, attach or link every generated file so the application can retrieve them from the container.',
            '',
            'Uploaded fixture files:',
            fileList,
          ].join('\n'),
        },
      ],
    },
  ];
}

function redactPayload(payload) {
  return {
    ...payload,
    tools: payload.tools.map((tool) =>
      tool.type === 'code_interpreter'
        ? {
            ...tool,
            container: {
              ...tool.container,
              file_ids: tool.container.file_ids.map((fileId) => `<${fileId}>`),
            },
          }
        : tool,
    ),
  };
}

function buildPayload(model, files) {
  return {
    model,
    include: RESPONSE_INCLUDE,
    max_tool_calls: 16,
    tools: [
      {
        type: 'code_interpreter',
        container: { type: 'auto', file_ids: files.map((file) => file.id) },
      },
    ],
    instructions:
      'You are validating Azure Code Interpreter template fidelity for Nova Unclassified artifact generation. The attached files are synthetic QA fixtures. Use Python packages that are available in the sandbox; do not invent unsupported package results.',
    input: buildInput(files),
  };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function createFileUploadForm(file, expiryStyle) {
  const form = new FormData();
  form.append('purpose', 'assistants');

  if (expiryStyle === 'bracket') {
    form.append('expires_after[anchor]', 'created_at');
    form.append('expires_after[seconds]', String(UPLOAD_EXPIRY_SECONDS));
  } else if (expiryStyle === 'json') {
    form.append(
      'expires_after',
      JSON.stringify({ anchor: 'created_at', seconds: UPLOAD_EXPIRY_SECONDS }),
    );
  }

  form.append('file', new Blob([file.data], { type: file.mime }), file.filename);
  return form;
}

async function uploadFile(baseURL, apiKey, file) {
  const attempts = ['bracket', 'json', 'none'];
  const errors = [];

  for (const expiryStyle of attempts) {
    const response = await fetch(`${baseURL}/files`, {
      method: 'POST',
      headers: { 'api-key': apiKey },
      body: createFileUploadForm(file, expiryStyle),
    });
    const text = await response.text();
    const body = parseJson(text);

    if (response.ok && body?.id) {
      return { ...file, id: body.id, upload: body };
    }

    errors.push({
      filename: file.filename,
      expiryStyle,
      status: response.status,
      body: body || text.slice(0, 1000),
    });
  }

  const error = new Error(`Azure file upload failed for ${file.filename}`);
  error.details = errors;
  throw error;
}

async function uploadFiles(baseURL, apiKey, files, outputDir) {
  const uploadedFiles = [];
  const errors = [];

  for (const file of files) {
    try {
      const uploaded = await uploadFile(baseURL, apiKey, file);
      uploadedFiles.push(uploaded);
      console.log(`Uploaded ${file.filename} as ${uploaded.id}`);
    } catch (error) {
      errors.push(error.details || error.message || String(error));
      break;
    }
  }

  const uploadReport = {
    uploaded: uploadedFiles.map((file) => ({
      filename: file.filename,
      id: file.id,
      bytes: file.data.length,
      mime: file.mime,
    })),
    errors,
  };
  fs.writeFileSync(path.join(outputDir, 'uploads.json'), JSON.stringify(uploadReport, null, 2));

  if (errors.length > 0) {
    const error = new Error('Azure file upload failed; details saved to uploads.json');
    error.uploadedFiles = uploadedFiles;
    throw error;
  }

  return uploadedFiles;
}

async function deleteUploadedFiles(baseURL, apiKey, files) {
  const cleanup = [];

  for (const file of files) {
    const response = await fetch(`${baseURL}/files/${encodeURIComponent(file.id)}`, {
      method: 'DELETE',
      headers: { 'api-key': apiKey },
    });
    const text = await response.text();
    cleanup.push({
      filename: file.filename,
      id: file.id,
      ok: response.ok,
      status: response.status,
      body: parseJson(text) || text.slice(0, 500),
    });
  }

  return cleanup;
}

async function deleteContainers(baseURL, apiKey, containerIds) {
  const cleanup = [];

  for (const containerId of containerIds) {
    const response = await fetch(`${baseURL}/containers/${encodeURIComponent(containerId)}`, {
      method: 'DELETE',
      headers: { 'api-key': apiKey },
    });
    const text = await response.text();
    cleanup.push({
      id: containerId,
      ok: response.ok,
      status: response.status,
      body: parseJson(text) || text.slice(0, 500),
    });
  }

  return cleanup;
}

function collectContainerIds(value, containerIds = new Set()) {
  if (!value || typeof value !== 'object') {
    return containerIds;
  }

  if (value.type === 'code_interpreter_call' && typeof value.container_id === 'string') {
    containerIds.add(value.container_id);
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectContainerIds(item, containerIds);
    }
    return containerIds;
  }

  for (const item of Object.values(value)) {
    collectContainerIds(item, containerIds);
  }
  return containerIds;
}

async function listContainerFiles(baseURL, apiKey, containerId) {
  const response = await fetch(`${baseURL}/containers/${encodeURIComponent(containerId)}/files`, {
    headers: { 'api-key': apiKey },
  });
  const text = await response.text();
  const body = parseJson(text);

  if (!response.ok) {
    return {
      containerId,
      files: [],
      error: { status: response.status, body: body || text.slice(0, 1000) },
    };
  }

  return { containerId, files: Array.isArray(body?.data) ? body.data : [], error: null };
}

function sanitizeFilename(value, fallback) {
  const base = path.basename(String(value || fallback));
  const sanitized = base.replace(/[^A-Za-z0-9._-]/g, '_');
  return sanitized || fallback;
}

function getContainerFileName(file, index) {
  return sanitizeFilename(
    file.path || file.filename || file.name || file.id,
    `container-file-${index}-${file.id || 'unknown'}`,
  );
}

async function downloadContainerFiles(baseURL, apiKey, containerReports, outputDir) {
  const downloadDir = path.join(outputDir, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });
  const downloads = [];

  for (const report of containerReports) {
    for (const [index, file] of report.files.entries()) {
      if (!file?.id) {
        downloads.push({
          containerId: report.containerId,
          ok: false,
          error: 'Container file did not include an id.',
          source: file,
        });
        continue;
      }

      const response = await fetch(
        `${baseURL}/containers/${encodeURIComponent(report.containerId)}/files/${encodeURIComponent(
          file.id,
        )}/content`,
        { headers: { 'api-key': apiKey } },
      );
      const name = getContainerFileName(file, index);
      const localName = `${report.containerId}-${file.id}-${name}`;
      const localPath = path.join(downloadDir, sanitizeFilename(localName, localName));

      if (!response.ok) {
        const text = await response.text();
        downloads.push({
          containerId: report.containerId,
          fileId: file.id,
          filename: name,
          ok: false,
          status: response.status,
          error: parseJson(text) || text.slice(0, 1000),
        });
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(localPath, buffer);
      downloads.push({
        containerId: report.containerId,
        fileId: file.id,
        filename: name,
        ok: true,
        bytes: buffer.length,
        path: localPath,
        source: file,
      });
    }
  }

  return downloads;
}

function readZipText(buffer) {
  const texts = [];
  let offset = 0;

  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const dataStart = nameStart + nameLength + extraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);

    if (name.endsWith('.xml')) {
      if (method === 0) {
        texts.push(data.toString('utf8'));
      } else if (method === 8) {
        try {
          texts.push(zlib.inflateRawSync(data).toString('utf8'));
        } catch {
          texts.push('');
        }
      }
    }

    offset = dataStart + compressedSize;
  }

  return texts.join('\n');
}

function analyzeOfficeFile(filePath) {
  const buffer = fs.readFileSync(filePath);
  const text = readZipText(buffer);

  return {
    validZip: text.length > 0,
    containsTbsNovaTitle: /TBS Nova/i.test(text),
    containsUnclassified: /Unclassified/i.test(text),
    containsTreasuryBoard: /Treasury Board/i.test(text),
  };
}

function getExtension(filename) {
  return path
    .extname(filename || '')
    .replace(/^\./, '')
    .toLowerCase();
}

function getGeneratedFilename(extension) {
  const baseNames = {
    docx: 'report',
    xlsx: 'metrics',
    pptx: 'briefing',
  };
  return `${GENERATED_NAME_PREFIX}-${baseNames[extension]}.${extension}`;
}

function analyzeDownloads(downloads) {
  const generated = downloads
    .filter((download) => download.ok && download.filename.includes(GENERATED_NAME_PREFIX))
    .map((download) => {
      const extension = getExtension(download.filename);
      const analysis =
        EXPECTED_OUTPUTS.includes(extension) && download.path
          ? analyzeOfficeFile(download.path)
          : { validZip: null, containsTbsNovaTitle: null, containsUnclassified: null };

      return {
        filename: download.filename,
        fileId: download.fileId,
        bytes: download.bytes,
        extension,
        analysis,
        manifest:
          extension === 'json' && download.path
            ? parseJson(fs.readFileSync(download.path, 'utf8'))
            : null,
      };
    });
  const manifest = generated.find(
    (item) => item.filename === `${GENERATED_NAME_PREFIX}-manifest.json`,
  )?.manifest;

  const checks = EXPECTED_OUTPUTS.map((extension) => {
    const filename = getGeneratedFilename(extension);
    const file = generated.find((item) => item.extension === extension);
    const manifestStatus = manifest?.artifacts?.[filename]?.status;
    return {
      extension,
      present: Boolean(file),
      containsTbsNovaTitle: file?.analysis.containsTbsNovaTitle ?? false,
      containsUnclassified: file?.analysis.containsUnclassified ?? false,
      manifestStatus: manifestStatus || null,
    };
  });

  return {
    expectedOutputs: EXPECTED_OUTPUTS,
    generated,
    manifestLimitations: Array.isArray(manifest?.limitations) ? manifest.limitations : [],
    checks,
    passed: checks.every(
      (check) =>
        check.present &&
        check.containsTbsNovaTitle &&
        check.containsUnclassified &&
        check.manifestStatus === 'generated',
    ),
  };
}

async function run() {
  const outputDir = path.join(
    process.cwd(),
    'output',
    'azure-code-interpreter-template-fidelity',
    new Date().toISOString().replace(/[:.]/g, '-'),
  );
  const files = writeFixtureFiles(outputDir);
  const baseURL = getBaseURL();
  const model = getModelName();
  const apiKey = getApiKey();
  const previewFiles = files.map((file, index) => ({ ...file, id: `file-preview-${index + 1}` }));
  const previewPayload = buildPayload(model || 'MODEL_NAME', previewFiles);

  fs.writeFileSync(
    path.join(outputDir, 'request.preview.json'),
    JSON.stringify(redactPayload(previewPayload), null, 2),
  );

  if (!live) {
    console.log(`Dry run complete. Fixture bundle written to ${outputDir}`);
    console.log('Run with --live and Azure Responses env vars to submit the fidelity request.');
    return;
  }

  if (!baseURL || !model || !apiKey) {
    throw new Error(
      'Live mode requires AZURE_OPENAI_RESPONSES_BASE_URL or AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_RESPONSES_MODEL or deployment env, and AZURE_OPENAI_API_KEY.',
    );
  }

  let uploadedFiles = [];
  let containerIds = [];
  const cleanup = { uploadedFiles: [], containers: [] };

  try {
    uploadedFiles = await uploadFiles(baseURL, apiKey, files, outputDir);
    const payload = buildPayload(model, uploadedFiles);
    fs.writeFileSync(
      path.join(outputDir, 'request.live.json'),
      JSON.stringify(redactPayload(payload), null, 2),
    );

    const response = await fetch(`${baseURL}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    const resultPath = path.join(outputDir, 'response.json');
    fs.writeFileSync(resultPath, text);

    if (!response.ok) {
      throw new Error(
        `Azure Responses request failed with ${response.status}; response saved to ${resultPath}`,
      );
    }

    const result = parseJson(text);
    containerIds = Array.from(collectContainerIds(result));
    const containerReports = [];

    for (const containerId of containerIds) {
      containerReports.push(await listContainerFiles(baseURL, apiKey, containerId));
    }

    fs.writeFileSync(
      path.join(outputDir, 'container-files.json'),
      JSON.stringify(containerReports, null, 2),
    );

    const downloads = await downloadContainerFiles(baseURL, apiKey, containerReports, outputDir);
    fs.writeFileSync(path.join(outputDir, 'downloads.json'), JSON.stringify(downloads, null, 2));

    const fidelity = {
      responseId: result?.id,
      status: result?.status,
      model: result?.model,
      containers: containerIds,
      downloads: downloads.map((download) => ({
        containerId: download.containerId,
        fileId: download.fileId,
        filename: download.filename,
        ok: download.ok,
        bytes: download.bytes,
        path: download.path,
        error: download.error,
      })),
      ...analyzeDownloads(downloads),
    };
    fs.writeFileSync(
      path.join(outputDir, 'fidelity-summary.json'),
      JSON.stringify(fidelity, null, 2),
    );

    console.log(`Live fidelity response saved to ${resultPath}`);
    console.log(`Fidelity summary saved to ${path.join(outputDir, 'fidelity-summary.json')}`);
  } finally {
    if (containerIds.length > 0) {
      cleanup.containers = await deleteContainers(baseURL, apiKey, containerIds);
    }
    if (uploadedFiles.length > 0) {
      cleanup.uploadedFiles = await deleteUploadedFiles(baseURL, apiKey, uploadedFiles);
    }
    fs.writeFileSync(path.join(outputDir, 'cleanup.json'), JSON.stringify(cleanup, null, 2));
  }
}

run().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
