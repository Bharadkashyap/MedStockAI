import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import connectDB from './config/db.js';
import routes from './routes/index.js';
import { errorHandler, notFound } from './middleware/error.js';
import { requestTrace } from './middleware/requestTrace.js';
import { scanAlerts } from './utils/inventory.js';
import { scanExchange } from './utils/exchangeStock.js';
import { runAutomatedReportsScan } from './services/reportScheduler.js';
import { startRetentionScheduler } from './services/retentionService.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing. Copy .env.example to .env first.');
  process.exit(1);
}

const app = express();
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(requestTrace);

app.get('/api/health', (req, res) => res.json({ success: true, message: 'MedStock AI API is running' }));
app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`));
    scanAlerts();
    setInterval(scanAlerts, 60 * 60 * 1000); // re-check expiry and low stock every hour
    scanExchange();
    setInterval(scanExchange, 60 * 60 * 1000); // keep Emergency Resource Exchange listings in line with real stock
    runAutomatedReportsScan();
    setInterval(runAutomatedReportsScan, 60 * 60 * 1000); // check and deliver scheduled inventory reports
    startRetentionScheduler(); // centralized daily log retention & database cleanup scheduler
  })
  .catch((err) => {
    console.error('Could not connect to MongoDB:', err.message);
    process.exit(1);
  });
