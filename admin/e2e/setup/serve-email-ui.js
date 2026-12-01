const path = require('path');
const express = require('express');
const { securityHeaders } = require('../../api/server/utils/securityHeaders');

// API calls are intercepted by the mocked-API specs; this server has no database or mail transport.
const app = express();
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(securityHeaders);
app.use('/api', (_req, res) => res.sendStatus(501));
app.use(express.static(clientDist));
app.use((_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
app.listen(Number(process.env.EMAIL_UI_TEST_PORT), '127.0.0.1');
