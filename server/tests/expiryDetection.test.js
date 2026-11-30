import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { runWithHospital } from '../lib/tenant.js';
import { computeInsights } from '../utils/ai.js';
import { getSettings } from '../utils/inventory.js';
import { getOrGenerateInsight } from '../services/geminiService.js';
import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import Hospital from '../models/Hospital.js';
import Category from '../models/Category.js';

test('AI Expiry Risk Detection & Verification for Tomorrow Batch', async (t) => {
  // Connect to database
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGO_URI);
  }

  const sterling = await Hospital.findOne({ name: /Sterling Hospital/i });
  assert.ok(sterling, 'Sterling Hospital should exist in database');

  await runWithHospital(sterling._id, async () => {
    const settings = await getSettings();

    // 1. Verify batch GHCGHCVGH exists in database and ensure it models tomorrow's expiry
    const targetBatch = await Batch.findOne({ batchNumber: 'GHCGHCVGH' }).populate('medicine');
    assert.ok(targetBatch, 'Batch GHCGHCVGH must exist in database');
    assert.equal(targetBatch.quantity, 50, 'Batch should have 50 units');

    // Keep test resilient by ensuring target batch models tomorrow's expiry relative to current time
    targetBatch.expiryDate = new Date(Date.now() + 24 * 3600 * 1000);
    await targetBatch.save();

    const daysLeft = Math.ceil((new Date(targetBatch.expiryDate) - Date.now()) / (24 * 3600 * 1000));
    assert.ok(daysLeft <= 2, `Batch expires tomorrow or soon (daysLeft = ${daysLeft})`);

    // 2. Run computeInsights() to test AI Expiry detection
    const insights = await computeInsights();
    const aiDetected = insights.expiry.find((e) => e.batchNumber === 'GHCGHCVGH');

    assert.ok(aiDetected, 'AI computeInsights().expiry MUST detect batch GHCGHCVGH');
    assert.equal(aiDetected.risk, 'high', 'Tomorrow expiry batch must have HIGH risk rating');
    assert.equal(aiDetected.daysLeft, daysLeft);
    assert.equal(aiDetected.quantity, 50);
    assert.equal(aiDetected.expectedUnsold, 50);
    assert.ok(aiDetected.explanation.includes('CRITICAL: Batch expires tomorrow') || aiDetected.explanation.includes('expires in'));
    assert.ok(aiDetected.action.includes('FEFO') || aiDetected.action.includes('supplier'));

    // 3. Test that AI insight generator (Gemini or deterministic fallback) explains the batch properly
    const insightResult = await getOrGenerateInsight({
      hospitalId: sterling._id,
      userId: new mongoose.Types.ObjectId(),
      insightType: 'expiry',
      medicineId: targetBatch.medicine._id,
      data: {
        name: targetBatch.medicine.name,
        batchNumber: targetBatch.batchNumber,
        daysLeft: aiDetected.daysLeft,
        quantity: aiDetected.quantity,
        expectedUnsold: aiDetected.expectedUnsold,
        valueAtRisk: aiDetected.valueAtRisk,
        risk: aiDetected.risk,
      },
    });

    assert.ok(insightResult.summary.includes('GHCGHCVGH') || insightResult.summary.includes('expire') || insightResult.summary.includes('risk'));
    assert.ok(insightResult.recommendedAction.length > 5);
    assert.ok(['high', 'critical'].includes(insightResult.urgency));
  });

  await mongoose.disconnect();
});
