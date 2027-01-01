import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NAV_BY_ROLE } from "../../config/navigation.js";
import {
  allocatePoolLines,
  computeBillSummary,
  formatInvoiceLineDisplay,
  getMedUnitPricing,
  getPoolAvail,
  validateBillingQty,
} from "../../utils/billingPricing.js";

const APP_SRC = readFileSync(
  fileURLToPath(new URL("../../App.jsx", import.meta.url)),
  "utf8",
);
const BILLING_SRC = readFileSync(
  fileURLToPath(new URL("./Billing.jsx", import.meta.url)),
  "utf8",
);

const LOOSE_PARACETAMOL = {
  _id: "med-pcm-loose",
  name: "Paracetamol",
  strength: "500mg",
  unit: "strip",
  mrp: 100,
  allowLooseSale: true,
  baseUnit: "Tablet",
  unitsPerStrip: 10,
  stripSellingPrice: 100,
  tabletSellingPrice: 10,
};

const NON_LOOSE_SYRUP = {
  _id: "med-syrup-std",
  name: "Ambroxol Syrup",
  unit: "bottle",
  mrp: 96,
  allowLooseSale: false,
};

const PCM_BATCHES = [
  {
    _id: "b1",
    batchNumber: "PCM-1",
    quantity: 100,
    reservedQuantity: 0,
    availableQuantity: 100,
    mrp: 10,
  },
];

test("Pharmacist Billing UI & State Tests", async (t) => {
  await t.test(
    "Pharmacist can access New Bill (/billing) and route renders <Billing />",
    () => {
      const pharmLinks = NAV_BY_ROLE.pharmacist.flatMap((g) => g.items);
      const newBill = pharmLinks.find((i) => i.to === "/billing");
      assert.ok(newBill, "New Bill link exists for pharmacist");
      assert.equal(newBill.label, "New Bill");
      assert.match(
        APP_SRC,
        /<Route\s+path="\/billing"\s+element=\{<Billing\s*\/>\}\s*\/>/,
      );
    },
  );

  await t.test(
    "Billing.jsx contains Tablet/Strip selector, dynamic tablet/strip quantity inputs, and /sales submission payload",
    () => {
      assert.match(BILLING_SRC, /data-testid="loose-unit-selector-panel"/);
      assert.match(
        BILLING_SRC,
        /isStrip \? 'Number of strips' : `Number of \$\{baseLabel\.toLowerCase\(\)\}s`/,
      );
      assert.match(BILLING_SRC, /billingUnit:\s*c\.billingUnit/);
      assert.match(BILLING_SRC, /api\.post\('\/sales'/);
    },
  );

  await t.test(
    "Loose-sale medicine enables Strip/Tablet pricing while non-loose medicine stays standard unit",
    () => {
      const loosePkg = getMedUnitPricing(LOOSE_PARACETAMOL);
      assert.equal(loosePkg.allowLoose, true);
      assert.equal(loosePkg.stripPrice, 100);
      assert.equal(loosePkg.tabletPrice, 10);
      assert.equal(loosePkg.unitsPerStrip, 10);

      const stdPkg = getMedUnitPricing(NON_LOOSE_SYRUP);
      assert.equal(stdPkg.allowLoose, false);
      assert.equal(stdPkg.stripPrice, 96);
    },
  );

  await t.test(
    "Selecting Tablet/Strip, changing cart quantities, removing item, and stock availability work accurately",
    () => {
      // 1. Add 5 tablets (₹50)
      let cart = [
        {
          lineKey: "pcm|tablet",
          med: LOOSE_PARACETAMOL,
          qty: 5,
          batches: PCM_BATCHES,
          batchId: "",
          billingUnit: "tablet",
        },
      ];
      let priced = allocatePoolLines(cart);
      assert.equal(priced[0].unitPrice, 10);
      assert.equal(priced[0].total, 50);
      assert.equal(priced[0].poolAvail, 100);
      assert.equal(priced[0].baseNeeded, 5);
      assert.equal(computeBillSummary(priced, 0).total, 50);

      // 2. Switch to Strip (5 strips = 50 tablets, ₹500) -> updates immediately
      cart = [{ ...cart[0], lineKey: "pcm|strip", billingUnit: "strip" }];
      priced = allocatePoolLines(cart);
      assert.equal(priced[0].unitPrice, 100);
      assert.equal(priced[0].baseNeeded, 50);
      assert.equal(priced[0].total, 500);
      assert.equal(computeBillSummary(priced, 0).total, 500);

      // 3. Add mixed sibling line (1 strip + 5 tablets = ₹150) + non-loose syrup (1 bottle = ₹96)
      cart = [
        {
          lineKey: "pcm|strip",
          med: LOOSE_PARACETAMOL,
          qty: 1,
          batches: PCM_BATCHES,
          batchId: "",
          billingUnit: "strip",
        },
        {
          lineKey: "pcm|tablet",
          med: LOOSE_PARACETAMOL,
          qty: 5,
          batches: PCM_BATCHES,
          batchId: "",
          billingUnit: "tablet",
        },
        {
          lineKey: "syr|unit",
          med: NON_LOOSE_SYRUP,
          qty: 1,
          batches: [{ _id: "sb1", quantity: 10, mrp: 96 }],
          batchId: "",
          billingUnit: "unit",
        },
      ];
      priced = allocatePoolLines(cart);
      assert.equal(computeBillSummary(priced, 0).total, 246);

      // 4. Remove syrup line -> total becomes 150
      cart = cart.filter((c) => c.lineKey !== "syr|unit");
      priced = allocatePoolLines(cart);
      assert.equal(computeBillSummary(priced, 0).total, 150);

      // 5. Pool availability check catches oversell across mixed lines (10 strips + 1 tablet = 101 > 100)
      const overCart = [
        {
          lineKey: "pcm|strip",
          med: LOOSE_PARACETAMOL,
          qty: 10,
          batches: PCM_BATCHES,
          batchId: "",
          billingUnit: "strip",
        },
        {
          lineKey: "pcm|tablet",
          med: LOOSE_PARACETAMOL,
          qty: 1,
          batches: PCM_BATCHES,
          batchId: "",
          billingUnit: "tablet",
        },
      ];
      const overPriced = allocatePoolLines(overCart);
      assert.equal(overPriced[0].poolOverAllocated, true);
      assert.equal(getPoolAvail(PCM_BATCHES), 100);
    },
  );

  await t.test(
    "Invalid quantities rejected & invoice display helper formats tablets vs strips cleanly",
    () => {
      assert.equal(validateBillingQty(0).valid, false);
      assert.equal(validateBillingQty(-1).valid, false);
      assert.equal(validateBillingQty("").valid, false);
      assert.equal(validateBillingQty(1.5).valid, false);
      assert.equal(validateBillingQty(5).valid, true);

      const invTab = formatInvoiceLineDisplay({
        billingUnit: "tablet",
        billedQuantity: 5,
        quantity: 5,
        unitsPerStrip: 10,
        unitLabel: "tablet",
        unitPrice: 10,
        lineTotal: 50,
      });
      assert.equal(invTab.displayQty, "5 Tablets");
      assert.equal(invTab.rate, 10);
      assert.equal(invTab.lineTotal, 50);
    },
  );
});
