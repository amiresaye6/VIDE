const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config');
const { getDb } = require('./db/database');

const healthRoutes = require('./routes/healthRoutes');
const projectRoutes = require('./routes/projectRoutes');
const filmRoutes = require('./routes/filmRoutes');
const ocrRoutes = require('./routes/ocrRoutes');
const exportRoutes = require('./routes/exportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');

const app = express();

// Ensure SQLite database initializes on boot
getDb();

app.use(cors());
app.use(express.json({ limit: '5mb' }));

app.use('/api/health', healthRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/projects', filmRoutes);
app.use('/api/projects', exportRoutes);
app.use('/api/ocr', ocrRoutes);

// Serve built offline React SPA in production
const clientDistDir = path.join(config.rootDir, 'client', 'dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err, req, res, _next) => {
  const status = err.statusCode || 500;
  res.status(status).json({
    error: err.message || 'Internal server error',
  });
});

app.listen(config.port, config.host, () => {
  console.log(`VIDE server listening at http://${config.host}:${config.port}`);
  console.log(`Archive Root: ${config.archiveRoot}`);
  console.log(
    `OCR Service:  ${config.ocrServiceUrl} (provider: ${config.ocrProvider || 'service-default'})`
  );
});
