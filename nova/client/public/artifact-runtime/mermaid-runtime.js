(function () {
  'use strict';

  var PROTOCOL_VERSION = 1;
  var MAX_TEXT_SIZE = 50000;
  var MAX_EDGES = 500;
  var MAX_SVG_SIZE = 2000000;
  var token = window.location.hash.slice(1);
  var LABEL_TAGS = ['div', 'span', 'p', 'br', 'strong', 'em', 'b', 'i', 'sub', 'sup'];
  var FORBIDDEN_TAGS = [
    'script',
    'a',
    'img',
    'iframe',
    'object',
    'embed',
    'audio',
    'video',
    'source',
    'form',
    'input',
    'button',
  ];
  var LABEL_STYLE_PROPERTIES = new Set([
    'align-items',
    'background-color',
    'box-sizing',
    'color',
    'direction',
    'display',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'height',
    'justify-content',
    'letter-spacing',
    'line-height',
    'margin',
    'max-height',
    'max-width',
    'min-height',
    'min-width',
    'opacity',
    'overflow',
    'overflow-wrap',
    'padding',
    'text-align',
    'text-decoration',
    'unicode-bidi',
    'vertical-align',
    'white-space',
    'width',
    'word-break',
    'word-spacing',
    '-webkit-line-clamp',
  ]);

  function send(type, requestId, payload) {
    window.parent.postMessage(
      Object.assign(
        {
          protocolVersion: PROTOCOL_VERSION,
          token: token,
          type: type,
          requestId: requestId,
        },
        payload || {},
      ),
      '*',
    );
  }

  function sanitizeSvg(svg) {
    var sourceDocument = new DOMParser().parseFromString(svg, 'image/svg+xml');
    var serializer = new XMLSerializer();
    var labelMarkup = Array.from(
      sourceDocument.querySelectorAll('foreignObject'),
      function (label) {
        var content = Array.from(label.childNodes, function (child) {
          return serializer.serializeToString(child);
        }).join('');
        return DOMPurify.sanitize(content, {
          ALLOWED_TAGS: LABEL_TAGS,
          ALLOWED_ATTR: ['class', 'style', 'xmlns'],
          FORBID_TAGS: FORBIDDEN_TAGS,
          FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'formaction'],
        });
      },
    );
    var sanitized = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['foreignObject'],
      FORBID_TAGS: FORBIDDEN_TAGS,
      FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'formaction'],
    });
    var documentNode = new DOMParser().parseFromString(sanitized, 'image/svg+xml');
    var foreignObjects = documentNode.querySelectorAll('foreignObject');
    foreignObjects.forEach(function (foreignObject, index) {
      if (!labelMarkup[index]) {
        return;
      }
      var labelDocument = new DOMParser().parseFromString(labelMarkup[index], 'text/html');
      labelDocument.body.querySelectorAll('*').forEach(function (element) {
        var safeDeclarations = [];
        for (var i = 0; i < element.style.length; i++) {
          var property = element.style.item(i).toLowerCase();
          if (LABEL_STYLE_PROPERTIES.has(property)) {
            safeDeclarations.push({
              property: property,
              value: element.style.getPropertyValue(property),
              priority: element.style.getPropertyPriority(property),
            });
          }
        }
        element.removeAttribute('style');
        for (var j = 0; j < safeDeclarations.length; j++) {
          var declaration = safeDeclarations[j];
          element.style.setProperty(declaration.property, declaration.value, declaration.priority);
        }
      });
      var nodes = Array.from(labelDocument.body.childNodes, function (node) {
        return documentNode.importNode(node, true);
      });
      foreignObject.replaceChildren.apply(foreignObject, nodes);
    });
    documentNode.querySelectorAll('*').forEach(function (element) {
      Array.from(element.attributes).forEach(function (attribute) {
        var name = attribute.name.toLowerCase();
        var value = attribute.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          name === 'src' ||
          name === 'srcset' ||
          ((name === 'href' || name === 'xlink:href') && !value.startsWith('#'))
        ) {
          element.removeAttribute(attribute.name);
        }
      });
    });
    var result = new XMLSerializer().serializeToString(documentNode.documentElement);
    if (result.length > MAX_SVG_SIZE) {
      throw new Error('Rendered diagram exceeds the local renderer output limit.');
    }
    return result;
  }

  async function render(message) {
    if (typeof message.definition !== 'string' || message.definition.length > MAX_TEXT_SIZE) {
      throw new Error('Diagram exceeds the local renderer limit.');
    }
    var theme = message.theme === 'dark' ? 'dark' : 'neutral';
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme,
      maxTextSize: MAX_TEXT_SIZE,
      maxEdges: MAX_EDGES,
      flowchart: {
        htmlLabels: true,
        curve: 'basis',
        nodeSpacing: 50,
        rankSpacing: 50,
        diagramPadding: 8,
        useMaxWidth: true,
        padding: 15,
        wrappingWidth: 200,
      },
    });
    await mermaid.parse(message.definition);
    var result = await mermaid.render('nova-mermaid-' + message.requestId, message.definition);
    return sanitizeSvg(result.svg);
  }

  window.addEventListener('message', function (event) {
    var message = event.data;
    if (
      event.source !== window.parent ||
      !message ||
      message.protocolVersion !== PROTOCOL_VERSION ||
      message.token !== token ||
      message.type !== 'render' ||
      typeof message.requestId !== 'string'
    ) {
      return;
    }
    render(message)
      .then(function (svg) {
        send('success', message.requestId, { svg: svg });
      })
      .catch(function (error) {
        var detail = error instanceof Error ? error.message : 'Unable to render diagram.';
        send('error', message.requestId, { error: detail.slice(0, 1000) });
      });
  });

  if (token) {
    send('ready', '', {});
  }
})();
