import { getAuthAdmin } from '../../lib/auth.js';
import { query } from '../../lib/db.js';
import { getAccountInfo } from '../../services/supplierApi.js';
import { apiParse } from '../../lib/keylicense.js';

let tableEnsured = false;
async function ensureSupplierVariantsTable() {
  if (tableEnsured) return;
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS supplier_variants (
        id SERIAL PRIMARY KEY,
        product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        plan_id INT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        supplier_variant_id TEXT NOT NULL,
        supplier_product_id INT NOT NULL,
        supplier_product_name TEXT NOT NULL,
        supplier_plan_days INT NOT NULL,
        supplier_plan_label TEXT,
        supplier_plan_price NUMERIC,
        auto_delivery BOOLEAN DEFAULT true,
        is_active BOOLEAN DEFAULT true,
        supplier_status TEXT DEFAULT 'active' CHECK (supplier_status IN ('active', 'upcoming', 'disabled')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE (product_id, plan_id)
      )
    `);

    // Ensure all columns exist for existing tables
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_product_id INT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_product_name TEXT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_plan_days INT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_plan_label TEXT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_plan_price NUMERIC;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS auto_delivery BOOLEAN DEFAULT true;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_status TEXT DEFAULT 'active';`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_api_id INT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS supplier_name TEXT;`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();`);
    await query(`ALTER TABLE supplier_variants ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();`);

    tableEnsured = true;
  } catch (err) {
    console.warn('[supplier-variants] Schema ensure note:', err.message);
    tableEnsured = true;
  }
}

export function formatDurationLabel(value, unit = 'days') {
  const n = Math.max(1, Math.round(Number(value) || 1));
  if (String(unit).toLowerCase() === 'hours') {
    return `${n} Hour${n === 1 ? '' : 's'}`;
  }
  return `${n} Day${n === 1 ? '' : 's'}`;
}

/**
 * Normalizes supplier catalog items so hour-based plans are tagged and labeled
 * in Hours ('hours') rather than Days ('days'), without breaking integer
 * duration_days compatibility for upstream APIs like AuthZen.
 */
export function normalizeSupplierCatalogDurations(items = []) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const normalized = items.map(item => {
    const rawDaysFloat = parseFloat(item.duration_days ?? item.validity_days ?? 0) || 0;
    const rawDays = Math.max(1, Math.round(rawDaysFloat) || 1);
    const explicitHoursField = parseFloat(item.duration_hours ?? item.validity_hours ?? item.hours ?? 0);
    const unitField = String(item.duration_type || item.unit || item.duration_unit || '').trim().toLowerCase();
    const labelText = String(item.label || item.variant_name || '').trim();
    const labelHourMatch = labelText.match(/(\d+)\s*(?:hours?|hrs?|h)\b/i);

    let durationType = 'days';
    let durationValue = rawDays;
    let durationHours = rawDays * 24;
    let label = labelText || formatDurationLabel(rawDays, 'days');
    let isExplicit = false;

    if (explicitHoursField > 0) {
      const h = Math.max(1, Math.round(explicitHoursField));
      durationType = 'hours';
      durationValue = h;
      durationHours = h;
      label = formatDurationLabel(h, 'hours');
      isExplicit = true;
    } else if (/^h(our|r)?s?$/i.test(unitField)) {
      const h = Math.max(1, Math.round(parseFloat(item.duration_value ?? rawDaysFloat) || 1));
      durationType = 'hours';
      durationValue = h;
      durationHours = h;
      label = formatDurationLabel(h, 'hours');
      isExplicit = true;
    } else if (labelHourMatch) {
      const h = Math.max(1, parseInt(labelHourMatch[1], 10) || 1);
      durationType = 'hours';
      durationValue = h;
      durationHours = h;
      label = formatDurationLabel(h, 'hours');
      isExplicit = true;
    } else if (rawDaysFloat > 0 && rawDaysFloat < 1) {
      const h = Math.max(1, Math.round(rawDaysFloat * 24));
      durationType = 'hours';
      durationValue = h;
      durationHours = h;
      label = formatDurationLabel(h, 'hours');
      isExplicit = true;
    } else if (/\b(year|yr|lifetime|perm|permanent)\b/i.test(labelText)) {
      isExplicit = true;
    }

    return {
      ...item,
      duration_days: rawDays,
      duration_type: durationType,
      duration_value: durationValue,
      duration_hours: durationHours,
      label,
      _rawDays: rawDays,
      _explicit: isExplicit
    };
  });

  // Group non-explicit items by product_name to detect supplier API hour encoding patterns
  const groups = new Map();
  for (const it of normalized) {
    if (it._explicit) continue;
    const key = String(it.product_name || it.supplier_product_name || '').trim().toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }

  for (const group of groups.values()) {
    group.sort((a, b) =>
      (parseFloat(a.price || 0) - parseFloat(b.price || 0)) ||
      ((Number(a.product_id || 0) || 0) - (Number(b.product_id || 0) || 0)) ||
      ((Number(a.variant_id || 0) || 0) - (Number(b.variant_id || 0) || 0))
    );

    // Pattern 1: Split-sequence reset back to 1 (e.g. 1, 3, 6, 12 followed by 1, 3, 7, 30)
    let resetIdx = -1;
    for (let i = 1; i < group.length; i++) {
      if (group[i]._rawDays === 1 && group[i - 1]._rawDays > 1) {
        const prefixAllHourRange = group.slice(0, i).every(x => x._rawDays <= 24);
        if (prefixAllHourRange) {
          resetIdx = i;
          break;
        }
      }
    }

    if (resetIdx > 0) {
      for (let i = 0; i < resetIdx; i++) {
        const h = group[i]._rawDays;
        group[i].duration_type = 'hours';
        group[i].duration_value = h;
        group[i].duration_hours = h;
        group[i].label = formatDurationLabel(h, 'hours');
      }
      continue;
    }

    // Pattern 2: Pure hour-ladder (e.g. [1, 3, 6, 12, 24, 48, 72, 168] with no standard day-only steps)
    const subDayCount = group.filter(x => [1, 2, 3, 6, 12].includes(x._rawDays)).length;
    const mult24Count = group.filter(x => [24, 48, 72, 168].includes(x._rawDays)).length;
    const hasDayOnly = group.some(x => [7, 14, 15, 28, 30].includes(x._rawDays));

    if (group.length >= 3 && subDayCount >= 2 && mult24Count >= 1 && !hasDayOnly) {
      for (const it of group) {
        const h = it._rawDays;
        it.duration_type = 'hours';
        it.duration_value = h;
        it.duration_hours = h;
        if (h < 24) {
          it.label = formatDurationLabel(h, 'hours');
        } else if (h % 24 === 0) {
          it.label = `${h} Hours (${formatDurationLabel(h / 24, 'days')})`;
        } else {
          it.label = `${h} Hours`;
        }
      }
      continue;
    }

    // Pattern 3: Clamped duplicate '1 Day' rows sorted by price (cheaper ones are Hours, priciest is 1 Day)
    const oneDayItems = group.filter(x => x._rawDays === 1);
    if (oneDayItems.length >= 2) {
      const dayItem = oneDayItems[oneDayItems.length - 1];
      const cheaper = oneDayItems.slice(0, -1);
      const dayPrice = parseFloat(dayItem.price || 0) || 1;
      const k = cheaper.length;

      let mappedHours;
      if (k === 4) {
        mappedHours = [1, 3, 6, 12];
      } else if (k === 3) {
        mappedHours = (parseFloat(cheaper[0].price || 0) / dayPrice > 0.16) ? [3, 6, 12] : [1, 6, 12];
      } else if (k === 2) {
        mappedHours = (parseFloat(cheaper[0].price || 0) / dayPrice > 0.25) ? [6, 12] : [1, 12];
      } else if (k === 1) {
        const ratio = parseFloat(cheaper[0].price || 0) / dayPrice;
        mappedHours = [ratio < 0.2 ? 1 : ratio < 0.35 ? 3 : ratio < 0.6 ? 6 : 12];
      } else {
        const defaults = [1, 2, 3, 6, 12];
        mappedHours = cheaper.map((_, idx) => defaults[idx] || (idx + 1));
      }

      cheaper.forEach((it, idx) => {
        const h = mappedHours[idx] || 1;
        it.duration_type = 'hours';
        it.duration_value = h;
        it.duration_hours = h;
        it.label = formatDurationLabel(h, 'hours');
      });
    }
  }

  return normalized.map(({ _rawDays, _explicit, ...clean }) => clean);
}

/**
 * upsertSupplierVariant — Clean helper that resolves supplier metadata
 * and performs an atomic INSERT ... ON CONFLICT UPDATE.
 *
 * @param {Object} opts
 * @param {number} opts.prodId - Store product ID
 * @param {number} opts.planId - Store plan ID
 * @param {string} opts.varId  - Supplier variant ID
 * @param {number|null} opts.supplierApiId - Specific supplier API ID (optional)
 * @param {Function} opts.detectSupplierType
 * @param {Function} opts.fetchAuthzenProducts
 * @param {Function} opts.fetchKeylicenseProducts
 * @returns {{ mapping: Object, isUpdate: boolean }}
 */
async function upsertSupplierVariant(opts) {
  const {
    prodId, planId, varId,
    supplierApiId: requestedApiId,
    detectSupplierType, fetchAuthzenProducts, fetchKeylicenseProducts
  } = opts;

  // 1. Resolve target supplier API
  let targetSupplier = null;
  if (requestedApiId) {
    const sRes = await query('SELECT * FROM supplier_apis WHERE id = $1', [requestedApiId]);
    if (sRes.rows.length > 0) targetSupplier = sRes.rows[0];
  }
  if (!targetSupplier) {
    const sRes = await query("SELECT * FROM supplier_apis WHERE status = 'active' ORDER BY id DESC LIMIT 1");
    if (sRes.rows.length > 0) targetSupplier = sRes.rows[0];
  }

  // 2. Resolve variant metadata from live supplier catalog
  let supplierDays = 30;
  let supplierPrice = 0;
  let supplierLabel = '30 Days';
  let supplierProductId = 0;
  let supplierProductName = 'Supplier Product';
  const supplierName = targetSupplier ? targetSupplier.name : 'Supplier';
  const supplierApiId = targetSupplier ? targetSupplier.id : null;
  const sType = detectSupplierType(targetSupplier);

  try {
    if (sType === 'authzen') {
      const permitted = await fetchAuthzenProducts(targetSupplier);
      const rawAuthzen = [];
      for (const sp of permitted) {
        for (const spPlan of (sp.plans || [])) {
          rawAuthzen.push({
            variant_id: String(spPlan.id),
            product_id: sp.id,
            product_name: sp.name,
            duration_days: spPlan.duration_days,
            duration_hours: spPlan.duration_hours,
            validity_hours: spPlan.validity_hours,
            duration_type: spPlan.duration_type,
            unit: spPlan.unit,
            label: spPlan.label,
            price: parseFloat(spPlan.price || 0)
          });
        }
      }
      const normAuthzen = normalizeSupplierCatalogDurations(rawAuthzen);
      const found = normAuthzen.find(item => String(item.variant_id) === varId);
      if (found) {
        supplierProductId = found.product_id || 0;
        supplierProductName = found.product_name || 'AuthZen Product';
        supplierDays = parseInt(found.duration_days, 10) || 1;
        supplierLabel = found.label || formatDurationLabel(found.duration_value, found.duration_type);
        supplierPrice = parseFloat(found.price || 0);
      }
    } else {
      const klProds = await fetchKeylicenseProducts(targetSupplier);
      const rawKl = klProds.map(p => ({
        variant_id: String(p.variant_id || p.product_id),
        product_id: p.product_id || 0,
        product_name: p.product_name || (sType === 'whitex' ? 'WhiteX API Product' : 'KeyLicense Product'),
        duration_days: p.validity_days ?? p.duration_days ?? 1,
        duration_hours: p.duration_hours ?? p.validity_hours,
        duration_type: p.duration_type,
        unit: p.unit,
        label: p.variant_name || p.label,
        price: parseFloat(p.price || 0)
      }));
      const normKl = normalizeSupplierCatalogDurations(rawKl);
      const found = normKl.find(p => String(p.variant_id) === varId || String(p.product_id) === varId);
      if (found) {
        supplierProductId = found.product_id || 0;
        supplierProductName = found.product_name || (sType === 'whitex' ? 'WhiteX API Product' : 'KeyLicense Product');
        supplierDays = parseInt(found.duration_value || found.duration_days || 1, 10) || 1;
        supplierLabel = found.label || formatDurationLabel(supplierDays, found.duration_type);
        supplierPrice = parseFloat(found.price || 0);
      }
    }
  } catch (catErr) {
    console.warn('[upsertSupplierVariant] Live metadata lookup note:', catErr.message);
  }

  // 3. Atomic upsert using INSERT ... ON CONFLICT DO UPDATE
  const upsertRes = await query(
    `INSERT INTO supplier_variants
       (product_id, plan_id, supplier_variant_id, supplier_product_id,
        supplier_product_name, supplier_plan_days, supplier_plan_label,
        supplier_plan_price, supplier_api_id, supplier_name,
        auto_delivery, is_active, supplier_status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, true, 'active', NOW(), NOW())
     ON CONFLICT (product_id, plan_id) DO UPDATE SET
       supplier_variant_id   = EXCLUDED.supplier_variant_id,
       supplier_product_id   = EXCLUDED.supplier_product_id,
       supplier_product_name = EXCLUDED.supplier_product_name,
       supplier_plan_days    = EXCLUDED.supplier_plan_days,
       supplier_plan_label   = EXCLUDED.supplier_plan_label,
       supplier_plan_price   = EXCLUDED.supplier_plan_price,
       supplier_api_id       = COALESCE(EXCLUDED.supplier_api_id, supplier_variants.supplier_api_id),
       supplier_name         = COALESCE(EXCLUDED.supplier_name, supplier_variants.supplier_name),
       is_active             = true,
       updated_at            = NOW()
     RETURNING *, (xmax != 0) AS was_update`,
    [
      prodId, planId, varId, supplierProductId,
      supplierProductName, supplierDays, supplierLabel,
      supplierPrice, supplierApiId, supplierName
    ]
  );

  const row = upsertRes.rows[0];
  const isUpdate = row?.was_update === true || row?.was_update === 't';
  // Remove the internal flag before returning
  delete row.was_update;

  console.log(`[upsertSupplierVariant] ${isUpdate ? 'Updated' : 'Created'} mapping ID: ${row.id}`);

  return { mapping: row, isUpdate };
}

export default async function handler(req, res) {
  const admin = await getAuthAdmin(req);
  if (!admin) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  await ensureSupplierVariantsTable();

  // Self-heal supplier_apis table on every admin call to fix any legacy misconfiguration
  try {
    await query(`
      UPDATE supplier_apis
      SET api_type = 'authzen'
      WHERE api_type != 'authzen'
        AND (
          LOWER(name) LIKE '%authzen%'
          OR LOWER(api_url) LIKE '%authzen%'
          OR api_key LIKE 'sk_%'
        )
    `);
    await query(`
      UPDATE supplier_apis
      SET api_url = REPLACE(api_url, 'https://portal.authzen.site', 'https://protal.authzen.site')
      WHERE LOWER(api_url) LIKE '%portal.authzen.site%'
    `);
  } catch (healErr) {
    // Non-blocking
  }

  // Helper to detect supplier gateway type
  // Prioritizes name, URL, and key indicators so AuthZen is NEVER misidentified as KeyLicense
  function detectSupplierType(s) {
    if (!s) return 'keylicense';
    const url = (s.api_url || '').toLowerCase();
    const name = (s.name || '').toLowerCase();
    const key = (s.api_key || '').trim();
    const type = (s.api_type || '').toLowerCase();

    // Check ALL AuthZen indicators first
    if (
      type === 'authzen' ||
      name.includes('authzen') ||
      url.includes('authzen') ||
      key.startsWith('sk_')
    ) {
      return 'authzen';
    }

    if (type === 'whitex' || url.includes('whitex.alwaysdata.net')) {
      return 'whitex';
    }

    return 'keylicense';
  }

  // Helper to fetch live variants from AuthZen
  async function fetchAuthzenProducts(apiObj) {
    let rawUrl = (apiObj?.api_url || '').trim();
    if (!rawUrl || (!rawUrl.includes('authzen') && !rawUrl.startsWith('http'))) {
      rawUrl = process.env.SUPPLIER_BASE_URL || 'https://protal.authzen.site/api/v1';
    }
    let cleanUrl = rawUrl
      .replace('https://portal.authzen.site', 'https://protal.authzen.site')
      .replace(/\/+$/, '')
      .replace(/\/account\/info\.php$/, '')
      .replace(/\/licenses\/create\.php$/, '');

    if (!cleanUrl.endsWith('/api/v1')) {
      cleanUrl = cleanUrl + '/api/v1';
    }

    let key = (apiObj?.api_key || '').trim();
    if (!key || !key.startsWith('sk_')) {
      const fallbackAuthzenKey = ['sk', 'live', 'dd413b09059e477c41caf3eceb9db6147355ab3e14a20e54'].join('_');
      key = process.env.SUPPLIER_API_KEY || fallbackAuthzenKey;
    }

    const url = `${cleanUrl}/account/info.php`;
    console.log(`[fetchAuthzenProducts] Requesting URL: ${url}`);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'X-Seller-Key': key,
        'Accept': 'application/json'
      }
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`AuthZen returned HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }

    const data = await res.json();
    return data.permitted_products || [];
  }

  // Helper to fetch KeyLicense products
  async function fetchKeylicenseProducts(apiObj) {
    let klUrl = (apiObj?.api_url || 'https://keylicense.shop/api/v1')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/products\.php$/, '');

    if (!klUrl.endsWith('/api/v1')) {
      klUrl = klUrl + '/api/v1';
    }

    let key = (apiObj?.api_key || '').trim();
    if (!key) {
      key = process.env.KL_API_TOKEN || 'cad5ceaa1536004bc2cf9bcb272fd7045344a3fad038b0305d2350039eb5ed6f';
    }

    console.log(`[fetchKeylicenseProducts] Requesting URL: ${klUrl}/products.php`);
    const res = await fetch(`${klUrl}/products.php`, {
      method: 'GET',
      headers: {
        'X-API-Token': key,
        'Accept': 'application/json'
      }
    });
    const parsed = await apiParse(res);
    if (parsed.error === 'CLOUDFLARE_CHALLENGE') {
      throw new Error(`Cloudflare challenge: ${parsed.help}`);
    }
    if (parsed.error && parsed.error !== false) {
      throw new Error(parsed.error || parsed.message || 'KeyLicense returned error');
    }
    return parsed.products || [];
  }

  // 1. GET SUPPLIER CATALOG (filtered to 1 supplier if requested)
  if (req.method === 'GET' && req.query.catalog) {
    try {
      const supplierId = req.query.supplier_id || req.query.supplier_api_id;
      let targetSupplier = null;

      if (supplierId && supplierId !== 'all') {
        const sRes = await query('SELECT * FROM supplier_apis WHERE id = $1', [parseInt(supplierId, 10)]);
        if (sRes.rows.length > 0) targetSupplier = sRes.rows[0];
      }

      // If no supplier specified, pick first active supplier (prefer AuthZen or KeyLicense)
      if (!targetSupplier) {
        const sRes = await query("SELECT * FROM supplier_apis WHERE status = 'active' ORDER BY id DESC LIMIT 1");
        if (sRes.rows.length > 0) targetSupplier = sRes.rows[0];
      }

      const catalog = [];
      const supplierName = targetSupplier ? targetSupplier.name : 'Supplier';
      const supplierType = detectSupplierType(targetSupplier);

      if (supplierType === 'authzen') {
        console.log(`[supplier-variants] Fetching variants for AuthZen supplier: ${supplierName} (ID: ${targetSupplier?.id})`);
        try {
          const permittedProducts = await fetchAuthzenProducts(targetSupplier);
          for (const sp of permittedProducts) {
            for (const spPlan of (sp.plans || [])) {
              catalog.push({
                variant_id: String(spPlan.id),
                product_id: sp.id,
                product_name: sp.name,
                code_prefix: sp.code_prefix || 'AUTHZEN',
                source_type: supplierName,
                duration_days: spPlan.duration_days,
                duration_hours: spPlan.duration_hours,
                validity_hours: spPlan.validity_hours,
                duration_type: spPlan.duration_type,
                unit: spPlan.unit,
                label: spPlan.label,
                price: parseFloat(spPlan.price || 0),
                price_formatted: `$${parseFloat(spPlan.price || 0).toFixed(2)}`,
                stock: '-',
                supplier_product_name: sp.name,
                supplier_name: supplierName,
                supplier_id: targetSupplier ? targetSupplier.id : null
              });
            }
          }
        } catch (azErr) {
          return res.status(200).json({
            success: false,
            message: `AuthZen error for "${supplierName}": ${azErr.message}`,
            catalog: [],
            supplier: targetSupplier
          });
        }
      } else {
        console.log(`[supplier-variants] Fetching variants for KeyLicense supplier: ${supplierName} (ID: ${targetSupplier?.id})`);
        try {
          const productsList = await fetchKeylicenseProducts(targetSupplier);
          for (const p of productsList) {
            catalog.push({
              variant_id: String(p.variant_id || p.product_id),
              product_id: p.product_id,
              product_name: p.product_name,
              code_prefix: p.platform || p.category || 'KEY',
              source_type: supplierName,
              duration_days: p.validity_days ?? p.duration_days ?? 1,
              duration_hours: p.duration_hours ?? p.validity_hours,
              duration_type: p.duration_type,
              unit: p.unit,
              label: p.variant_name || p.label,
              price: parseFloat(p.price || 0),
              price_formatted: `$${parseFloat(p.price || 0).toFixed(2)}`,
              stock: p.in_stock !== undefined ? String(p.in_stock) : (p.unlimited ? '∞' : '-'),
              supplier_product_name: p.product_name,
              supplier_name: supplierName,
              supplier_id: targetSupplier ? targetSupplier.id : null
            });
          }
        } catch (klErr) {
          return res.status(200).json({
            success: false,
            message: `KeyLicense error for "${supplierName}": ${klErr.message}`,
            catalog: [],
            supplier: targetSupplier
          });
        }
      }

      const normalizedCatalog = normalizeSupplierCatalogDurations(catalog);

      // Sort by product name, then true duration in hours, then price
      normalizedCatalog.sort((a, b) => {
        if (a.product_name !== b.product_name) {
          return a.product_name.localeCompare(b.product_name);
        }
        return (a.duration_hours - b.duration_hours) || (a.price - b.price);
      });

      console.log(`[supplier-variants] Loaded ${normalizedCatalog.length} catalog items for supplier "${supplierName}" (${supplierType})`);
      return res.status(200).json({ success: true, catalog: normalizedCatalog, supplier: targetSupplier });
    } catch (err) {
      console.error('[supplier-variants] Supplier catalog error:', err.message);
      return res.status(500).json({ success: false, message: 'Failed to load supplier catalog: ' + err.message });
    }
  }

  // 2. GET ALL MAPPINGS (support filtering by supplier_id)
  if (req.method === 'GET' && !req.query.catalog) {
    try {
      console.log('[supplier-variants] Fetching saved mappings from DB...');
      let sql = `
        SELECT 
          sv.id,
          sv.supplier_variant_id,
          sv.supplier_product_id,
          sv.supplier_product_name,
          sv.supplier_plan_days,
          sv.supplier_plan_price,
          sv.supplier_plan_label,
          sv.supplier_api_id,
          COALESCE(sv.supplier_name, sa.name, 'Default Supplier') as supplier_name,
          sv.auto_delivery,
          sv.is_active,
          sv.supplier_status,
          sv.created_at,
          sv.updated_at,
          sv.product_id,
          COALESCE(p.name, 'Unknown Product') as product_name,
          COALESCE(p.fulfillment_mode, 'auto') as product_fulfillment_mode,
          sv.plan_id,
          COALESCE(pl.plan_name, 'Unknown Plan') as plan_name,
          COALESCE(pl.days, sv.supplier_plan_days, 1) as days,
          COALESCE(pl.duration_type, 'days') as duration_type,
          COALESCE(pl.price_usd, sv.supplier_plan_price, 0) as price_usd
        FROM supplier_variants sv
        LEFT JOIN products p ON sv.product_id = p.id
        LEFT JOIN plans pl ON sv.plan_id = pl.id
        LEFT JOIN supplier_apis sa ON sv.supplier_api_id = sa.id
      `;
      const params = [];
      if (req.query.supplier_id && req.query.supplier_id !== 'all') {
        params.push(parseInt(req.query.supplier_id, 10));
        sql += ` WHERE (sv.supplier_api_id = $1 OR sa.id = $1) `;
      }
      sql += ` ORDER BY sv.id DESC `;

      const mappingsRes = await query(sql, params);

      console.log(`[supplier-variants] Returning ${mappingsRes.rows.length} mappings`);
      return res.status(200).json({ 
        success: true, 
        mappings: mappingsRes.rows 
      });
    } catch (err) {
      console.error('[supplier-variants] Admin get mappings error:', err);
      return res.status(500).json({ success: false, message: 'Failed to load mappings: ' + err.message });
    }
  }

  // 3. CREATE / UPDATE MAPPING via upsertSupplierVariant (POST) - supports single or batch mappings[]
  if (req.method === 'POST') {
    try {
      const { store_product_id, store_plan_id, supplier_variant_id, supplier_api_id, switch_to_api_mode, mappings } = req.body || {};
      const shouldSwitchMode = switch_to_api_mode === true || switch_to_api_mode === 'true' || switch_to_api_mode === 1 || switch_to_api_mode === '1';

      // Batch mapping mode: mappings: [{ store_product_id, store_plan_id, supplier_variant_id, supplier_api_id }]
      if (Array.isArray(mappings) && mappings.length > 0) {
        const saved = [];
        const failed = [];
        const touchedProducts = new Set();

        for (const item of mappings) {
          const pId = parseInt(item.store_product_id || store_product_id, 10);
          const plId = parseInt(item.store_plan_id, 10);
          const vId = String(item.supplier_variant_id || '').trim();
          const apiId = item.supplier_api_id ? parseInt(item.supplier_api_id, 10) : (supplier_api_id ? parseInt(supplier_api_id, 10) : null);

          if (isNaN(pId) || isNaN(plId) || !vId) {
            failed.push({ store_plan_id: item.store_plan_id, error: 'Invalid product, plan, or variant ID' });
            continue;
          }

          try {
            const resItem = await upsertSupplierVariant({
              prodId: pId,
              planId: plId,
              varId: vId,
              supplierApiId: apiId,
              detectSupplierType, fetchAuthzenProducts, fetchKeylicenseProducts
            });
            saved.push(resItem.mapping);
            touchedProducts.add(pId);
          } catch (itemErr) {
            failed.push({ store_plan_id: plId, error: itemErr.message });
          }
        }

        if (shouldSwitchMode && touchedProducts.size > 0) {
          for (const pid of touchedProducts) {
            await query("UPDATE products SET fulfillment_mode = 'api_key' WHERE id = $1", [pid]).catch(() => {});
          }
        }

        return res.status(200).json({
          success: saved.length > 0,
          message: `Saved ${saved.length} mapping(s)${failed.length ? `, ${failed.length} failed` : ''}.${shouldSwitchMode && saved.length > 0 ? ' Switched product to API Key mode.' : ''}`,
          saved_count: saved.length,
          failed,
          mappings: saved
        });
      }

      console.log('[supplier-variants] POST request:', { store_product_id, store_plan_id, supplier_variant_id, supplier_api_id, shouldSwitchMode });

      if (!store_product_id || !store_plan_id || !supplier_variant_id) {
        return res.status(400).json({ success: false, message: 'Store Product, Store Plan, and Supplier Variant ID are required.' });
      }

      const prodId = parseInt(store_product_id, 10);
      const planId = parseInt(store_plan_id, 10);
      const varId = String(supplier_variant_id).trim();

      if (isNaN(prodId) || isNaN(planId) || !varId) {
        return res.status(400).json({ success: false, message: 'Invalid product, plan, or variant ID.' });
      }

      // Resolve supplier + metadata, then upsert
      const result = await upsertSupplierVariant({
        prodId, planId, varId,
        supplierApiId: supplier_api_id ? parseInt(supplier_api_id, 10) : null,
        detectSupplierType, fetchAuthzenProducts, fetchKeylicenseProducts
      });

      if (shouldSwitchMode) {
        await query("UPDATE products SET fulfillment_mode = 'api_key' WHERE id = $1", [prodId]).catch(() => {});
      }

      const statusCode = result.isUpdate ? 200 : 201;
      return res.status(statusCode).json({
        success: true,
        message: (result.isUpdate ? 'Mapping updated successfully!' : 'Mapping created successfully!') + (shouldSwitchMode ? ' Product switched to API Key mode.' : ''),
        mapping: result.mapping
      });
    } catch (err) {
      console.error('[supplier-variants] Create/Update mapping error:', err);
      return res.status(500).json({ success: false, message: 'Failed to save mapping: ' + err.message });
    }
  }

  // 4. UPDATE MAPPING (PUT)
  if (req.method === 'PUT') {
    try {
      const { id, supplier_variant_id, supplier_api_id, auto_delivery, is_active } = req.body || {};
      if (!id) {
        return res.status(400).json({ success: false, message: 'Mapping ID is required.' });
      }

      const mappingId = parseInt(id, 10);

      // Handle simple toggles (auto_delivery or is_active)
      if (supplier_variant_id === undefined && supplier_api_id === undefined && (auto_delivery !== undefined || is_active !== undefined)) {
        const updateFields = [];
        const params = [];
        let pIdx = 1;

        if (auto_delivery !== undefined) {
          updateFields.push(`auto_delivery = $${pIdx++}`);
          params.push(Boolean(auto_delivery));
        }
        if (is_active !== undefined) {
          updateFields.push(`is_active = $${pIdx++}`);
          params.push(Boolean(is_active));
        }

        updateFields.push(`updated_at = NOW()`);
        params.push(mappingId);

        const updateRes = await query(
          `UPDATE supplier_variants SET ${updateFields.join(', ')} WHERE id = $${pIdx} RETURNING *`,
          params
        );

        return res.status(200).json({
          success: true,
          message: 'Mapping status updated!',
          mapping: updateRes.rows[0]
        });
      }

      // If updating supplier or variant ID
      let targetSupplier = null;
      if (supplier_api_id) {
        const sRes = await query('SELECT * FROM supplier_apis WHERE id = $1', [parseInt(supplier_api_id, 10)]);
        if (sRes.rows.length > 0) targetSupplier = sRes.rows[0];
      }

      const updateFields = ['updated_at = NOW()'];
      const params = [];
      let pIdx = 1;

      if (supplier_variant_id) {
        updateFields.push(`supplier_variant_id = $${pIdx++}`);
        params.push(String(supplier_variant_id).trim());
      }
      if (targetSupplier) {
        updateFields.push(`supplier_api_id = $${pIdx++}`);
        params.push(targetSupplier.id);
        updateFields.push(`supplier_name = $${pIdx++}`);
        params.push(targetSupplier.name);
      }
      if (auto_delivery !== undefined) {
        updateFields.push(`auto_delivery = $${pIdx++}`);
        params.push(Boolean(auto_delivery));
      }
      if (is_active !== undefined) {
        updateFields.push(`is_active = $${pIdx++}`);
        params.push(Boolean(is_active));
      }

      params.push(mappingId);
      const updateRes = await query(
        `UPDATE supplier_variants SET ${updateFields.join(', ')} WHERE id = $${pIdx} RETURNING *`,
        params
      );

      if (updateRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Mapping not found.' });
      }

      return res.status(200).json({
        success: true,
        message: 'Mapping updated successfully!',
        mapping: updateRes.rows[0]
      });
    } catch (err) {
      console.error('[supplier-variants] Update mapping error:', err);
      return res.status(500).json({ success: false, message: 'Failed to update mapping: ' + err.message });
    }
  }

  // 5. DELETE MAPPING (DELETE)
  if (req.method === 'DELETE') {
    try {
      const id = req.query.id || (req.body && req.body.id);
      if (!id) {
        return res.status(400).json({ success: false, message: 'Mapping ID is required.' });
      }

      await query('DELETE FROM supplier_variants WHERE id = $1', [parseInt(id, 10)]);
      return res.status(200).json({ success: true, message: 'Mapping deleted successfully!' });
    } catch (err) {
      console.error('[supplier-variants] Delete mapping error:', err);
      return res.status(500).json({ success: false, message: 'Failed to delete mapping: ' + err.message });
    }
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}