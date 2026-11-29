import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import WebSocket from 'ws';
import { pathToFileURL } from 'node:url';

dotenv.config();

// 🔧 FIX : détection serverless AVANT toute validation (utilisée plus bas)
const isServerlessEarly =
  !!process.env.NETLIFY ||
  !!process.env.VERCEL ||
  !!process.env.AWS_LAMBDA_FUNCTION_NAME;

// =============================================
// 🔧 FIX : validation stricte des variables d'environnement
// =============================================
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const JWT_SECRET_RAW = process.env.JWT_SECRET;

console.log('🔍 Démarrage du backend...');
console.log('Supabase URL:', SUPABASE_URL ? 'OK' : '❌ MANQUANTE');
console.log('Service Key :', SUPABASE_KEY ? 'OK' : '❌ MANQUANTE');
console.log('JWT_SECRET  :', JWT_SECRET_RAW ? 'OK' : '❌ MANQUANT');

if (!SUPABASE_URL) {
  console.error('❌ SUPABASE_URL (ou VITE_SUPABASE_URL) est requis.');
  throw new Error('SUPABASE_URL manquant');
}
if (!SUPABASE_KEY) {
  console.error('❌ SUPABASE_SERVICE_ROLE_KEY est requis (service_role, PAS anon).');
  throw new Error('SUPABASE_SERVICE_ROLE_KEY manquant');
}

if (!JWT_SECRET_RAW && (isServerlessEarly || process.env.NODE_ENV === 'production')) {
  console.error('❌ JWT_SECRET est requis en production/serverless.');
  throw new Error('JWT_SECRET manquant');
}
if (!JWT_SECRET_RAW) {
  console.warn('⚠️  JWT_SECRET absent — fallback DEV (INSÉCURISÉ, ne pas utiliser en prod)');
}
const JWT_SECRET = JWT_SECRET_RAW || 'dev_secret_change_me_in_prod';

// =============================================
// INIT APP + SUPABASE
// =============================================
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  realtime: { transport: WebSocket },
});

// =============================================
// 🔥 SUPABASE STORAGE — bucket logos tenants
// =============================================
const LOGO_BUCKET = 'tenant-logos';

async function ensureLogoBucket() {
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const exists = (buckets || []).find(b => b.name === LOGO_BUCKET);
    if (!exists) {
      const { error } = await supabase.storage.createBucket(LOGO_BUCKET, { public: true });
      if (error) console.warn('[storage] createBucket:', error.message);
      else console.log(`✅ Bucket "${LOGO_BUCKET}" créé (public)`);
    } else if (!exists.public) {
      const { error } = await supabase.storage.updateBucket(LOGO_BUCKET, { public: true });
      if (error) console.warn('[storage] updateBucket:', error.message);
      else console.log(`✅ Bucket "${LOGO_BUCKET}" forcé public`);
    } else {
      console.log(`✅ Bucket "${LOGO_BUCKET}" déjà public`);
    }
  } catch (e) {
    console.warn('[storage] ensureLogoBucket échec:', e.message);
  }
}
ensureLogoBucket();

async function uploadLogoToStorage(dataUrlOrUrl, slug) {
  if (!dataUrlOrUrl) return null;
  if (/^https?:\/\//i.test(dataUrlOrUrl)) return dataUrlOrUrl;

  const m = dataUrlOrUrl.match(/^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i);
  if (!m) throw new Error('Format logo invalide (attendu data:image/...;base64,...)');

  const contentType = m[1];
  const ext = contentType.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const buffer = Buffer.from(m[2], 'base64');

  if (buffer.length > 3 * 1024 * 1024) {
    throw new Error('Logo trop volumineux (max 3 Mo)');
  }

  const path = `logos/${slug}-${Date.now()}.${ext}`;
  try {
    const { error } = await supabase.storage
      .from(LOGO_BUCKET)
      .upload(path, buffer, { contentType, upsert: true });
    if (error) throw error;

    const { data: { publicUrl } } = supabase.storage
      .from(LOGO_BUCKET)
      .getPublicUrl(path);
    return publicUrl;
  } catch (e) {
    console.warn('[storage] upload échec, fallback data URL:', e.message);
    return dataUrlOrUrl;
  }
}

// =============================================
// 🔧 FIX : helper bcrypt sûr
// =============================================
async function safeComparePassword(password, hash) {
  if (!hash || typeof hash !== 'string' || !hash.startsWith('$2')) {
    console.error('[bcrypt] hash absent ou invalide');
    return false;
  }
  try {
    return await bcrypt.compare(password, hash);
  } catch (e) {
    console.error('[bcrypt] erreur compare:', e.message);
    return false;
  }
}

// =============================================
// HEALTH / TEST
// =============================================
app.get('/api/test', (req, res) => {
  res.json({ message: 'Backend OK - Multitenant' });
});

app.get('/api/health', async (req, res) => {
  try {
    const { error } = await supabase.from('users').select('id').limit(1);
    if (error) throw error;
    res.json({
      success: true,
      env: {
        supabaseUrl: !!SUPABASE_URL,
        serviceKey: !!SUPABASE_KEY,
        jwtSecret: !!JWT_SECRET_RAW,
      },
      db: 'ok',
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// =============================================
// 🔥 MULTITENANT - MIDDLEWARE
// =============================================
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ success: false, error: 'Token manquant' });
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Token invalide' });
  }
}

function resolveTenant(req, res, next) {
  const tenantId = req.user?.tenant_id || req.headers['x-tenant-id'];
  if (req.user?.role === 'super_admin' && req.path.startsWith('/api/tenants')) {
    req.tenantId = tenantId || null;
    return next();
  }
  if (!tenantId) {
    return res.status(400).json({ success: false, error: 'Tenant manquant. Reconnectez-vous.' });
  }
  req.tenantId = tenantId;
  next();
}

const withTenant = (query, tenantId) => query.eq('tenant_id', tenantId);

// =============================================
// 🔥 TENANTS - Super Admin uniquement
// =============================================
app.get('/api/tenants', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') return res.status(403).json({ success: false, error: 'Accès refusé' });
    const { data, error } = await supabase.from('tenants').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ success: true, data });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

app.get('/api/tenants/by-slug/:slug', authenticateToken, async (req, res) => {
  try {
    const slug = req.params.slug.toLowerCase().trim();
    const { data: tenant, error } = await supabase
      .from('tenants').select('*').eq('slug', slug).maybeSingle();
    if (error || !tenant) {
      return res.status(404).json({ success: false, error: 'Tenant introuvable' });
    }
    if (req.user.role !== 'super_admin' && req.user.tenant_id !== tenant.id) {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }
    res.json({ success: true, tenant });
  } catch (e) {
    console.error('[GET /tenants/by-slug]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/tenants', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }
    const {
      nom, slug, adresse, telephone, email, domaine,
      admin_email, admin_password, admin_name,
      logo_url, description, devise, site_web,
    } = req.body;

    if (!nom || !slug || !admin_email || !admin_password) {
      return res.status(400).json({
        success: false,
        error: 'Nom, slug, email admin et mot de passe requis',
      });
    }

    const cleanSlug = slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');

    const { data: existing } = await supabase
      .from('tenants').select('id').eq('slug', cleanSlug).maybeSingle();
    if (existing) {
      return res.status(400).json({ success: false, error: `Le slug "${cleanSlug}" est déjà utilisé` });
    }

    let finalLogoUrl = null;
    if (logo_url) {
      try {
        finalLogoUrl = await uploadLogoToStorage(logo_url, cleanSlug);
      } catch (e) {
        return res.status(400).json({ success: false, error: `Logo invalide : ${e.message}` });
      }
    }

    const { data: tenant, error: tErr } = await supabase
      .from('tenants')
      .insert({
        nom,
        slug: cleanSlug,
        domaine: domaine || null,
        adresse: adresse || null,
        telephone: telephone || null,
        email: email || null,
        description: description || null,
        devise: devise || 'FC',
        site_web: site_web || null,
        logo_url: finalLogoUrl,
        statut: 'actif',
      })
      .select()
      .single();
    if (tErr) throw tErr;

    const adminUsername = admin_email.split('@')[0].toLowerCase().trim();
    const adminLogin = `${adminUsername}@${cleanSlug}`;
    const hashed = await bcrypt.hash(admin_password, 10);
    const { data: admin, error: uErr } = await supabase
      .from('users')
      .insert({
        email: adminLogin,
        username: adminUsername,
        password: hashed,
        full_name: admin_name || 'Admin',
        role: 'admin',
        active: true,
        tenant_id: tenant.id,
        permissions: [],
      })
      .select()
      .single();
    if (uErr) throw uErr;
    delete admin.password;

    await supabase.from('settings').insert([
      { key: 'pharmacy_name', value: nom, tenant_id: tenant.id },
      { key: 'currency', value: devise || 'FC', tenant_id: tenant.id },
    ]);

    res.json({ success: true, data: { tenant, admin } });
  } catch (e) {
    console.error('[POST /tenants]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put('/api/tenants/:id', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('tenants').select('id, slug').eq('id', req.params.id).maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) return res.status(404).json({ success: false, error: 'Tenant introuvable' });

    const {
      nom, adresse, telephone, email, domaine, description,
      devise, site_web, statut, logo_url,
    } = req.body;

    const update = {};
    if (nom !== undefined) update.nom = nom;
    if (adresse !== undefined) update.adresse = adresse;
    if (telephone !== undefined) update.telephone = telephone;
    if (email !== undefined) update.email = email;
    if (domaine !== undefined) update.domaine = domaine;
    if (description !== undefined) update.description = description;
    if (devise !== undefined) update.devise = devise;
    if (site_web !== undefined) update.site_web = site_web;
    if (statut !== undefined) update.statut = statut;

    if (logo_url !== undefined) {
      if (logo_url === '' || logo_url === null) {
        update.logo_url = null;
      } else {
        try {
          update.logo_url = await uploadLogoToStorage(logo_url, existing.slug);
        } catch (e) {
          return res.status(400).json({ success: false, error: `Logo invalide : ${e.message}` });
        }
      }
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ success: false, error: 'Aucune modification fournie' });
    }

    const { data, error } = await supabase
      .from('tenants').update(update).eq('id', req.params.id).select().maybeSingle();
    if (error) throw error;

    res.json({ success: true, data });
  } catch (e) {
    console.error('[PUT /tenants/:id]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.delete('/api/tenants/:id', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }

    const { data: users, error: uErr } = await supabase
      .from('users').select('id, role').eq('tenant_id', req.params.id);
    if (uErr) throw uErr;

    if (users && users.length > 1) {
      return res.status(400).json({
        success: false,
        error: `Impossible : ${users.length} utilisateur(s) encore rattachés. Supprime-les d'abord.`,
      });
    }

    await supabase.from('settings').delete().eq('tenant_id', req.params.id);

    const { error } = await supabase.from('tenants').delete().eq('id', req.params.id);
    if (error) throw error;

    res.json({ success: true });
  } catch (e) {
    console.error('[DELETE /tenants/:id]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// =============================================
// 🔥 TENANT COURANT — infos pour tickets & étiquettes
// =============================================
app.get('/api/tenant/me', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data: tenant, error } = await supabase
      .from('tenants')
      .select('id, nom, slug, adresse, telephone, email, logo_url, description, devise, site_web, statut')
      .eq('id', req.tenantId)
      .maybeSingle();
    if (error) throw error;
    if (!tenant) return res.status(404).json({ success: false, error: 'Tenant introuvable' });

    const { data: settings } = await withTenant(
      supabase
        .from('settings')
        .select('key, value')
        .in('key', ['pharmacy_name', 'pharmacy_slogan', 'pharmacy_footer', 'currency']),
      req.tenantId
    );
    const sMap = Object.fromEntries((settings || []).map(s => [s.key, s.value]));

    res.json({
      success: true,
      data: {
        id: tenant.id,
        slug: tenant.slug,
        nom: tenant.nom,
        adresse: tenant.adresse,
        telephone: tenant.telephone,
        email: tenant.email,
        logo_url: tenant.logo_url,
        description: tenant.description,
        devise: tenant.devise || 'FC',
        pharmacy_name: sMap.pharmacy_name || tenant.nom,
        slogan: sMap.pharmacy_slogan || 'Votre santé, notre priorité',
        footer: sMap.pharmacy_footer || 'Merci de votre confiance !',
        currency: sMap.currency || tenant.devise || 'FC',
      },
    });
  } catch (e) {
    console.error('[GET /tenant/me]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put('/api/tenant/me', authenticateToken, resolveTenant, async (req, res) => {
  try {
    if (!['admin', 'super_admin'].includes(req.user.role)) {
      return res.status(403).json({ success: false, error: 'Accès refusé' });
    }

    const {
      nom, adresse, telephone, email, logo_url,
      description, devise, site_web, slogan, footer,
    } = req.body;

    const update = {};
    if (nom !== undefined) update.nom = nom;
    if (adresse !== undefined) update.adresse = adresse;
    if (telephone !== undefined) update.telephone = telephone;
    if (email !== undefined) update.email = email;
    if (description !== undefined) update.description = description;
    if (devise !== undefined) update.devise = devise;
    if (site_web !== undefined) update.site_web = site_web;

    if (logo_url !== undefined) {
      if (logo_url === '' || logo_url === null) {
        update.logo_url = null;
      } else {
        try {
          const { data: existing } = await supabase
            .from('tenants').select('slug').eq('id', req.tenantId).maybeSingle();
          update.logo_url = await uploadLogoToStorage(logo_url, existing?.slug || req.tenantId);
        } catch (e) {
          return res.status(400).json({ success: false, error: `Logo invalide : ${e.message}` });
        }
      }
    }

    if (Object.keys(update).length > 0) {
      const { error } = await supabase.from('tenants').update(update).eq('id', req.tenantId);
      if (error) throw error;
    }

    const upserts = [];
    if (nom !== undefined) upserts.push({ key: 'pharmacy_name', value: nom });
    if (slogan !== undefined) upserts.push({ key: 'pharmacy_slogan', value: slogan });
    if (footer !== undefined) upserts.push({ key: 'pharmacy_footer', value: footer });
    if (devise !== undefined) upserts.push({ key: 'currency', value: devise });

    for (const u of upserts) {
      const { data: existing } = await supabase.from('settings')
        .select('key').eq('key', u.key).eq('tenant_id', req.tenantId).maybeSingle();
      if (existing) {
        await supabase.from('settings')
          .update({ value: u.value, updated_at: new Date().toISOString() })
          .eq('key', u.key).eq('tenant_id', req.tenantId);
      } else {
        await supabase.from('settings').insert({ ...u, tenant_id: req.tenantId });
      }
    }

    res.json({ success: true });
  } catch (e) {
    console.error('[PUT /tenant/me]', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// =============================================
// DASHBOARD
// =============================================
app.get('/api/dashboard/stats', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const startISO = startOfDay.toISOString();
    const endISO = endOfDay.toISOString();

    const { data: todaySales, error: salesError } = await withTenant(
      supabase.from('sales').select('total_amount, payment_method, client_id').gte('sale_date', startISO).lt('sale_date', endISO),
      req.tenantId
    );
    if (salesError) throw salesError;

    const caJour = todaySales.reduce((sum, s) => sum + (s.total_amount || 0), 0);
    const nbVentesJour = todaySales.length;
    const paymentStats = {};
    todaySales.forEach(s => { const key = s.payment_method || 'cash'; paymentStats[key] = (paymentStats[key] || 0) + (s.total_amount || 0); });

    const { data: allProducts, error: productError } = await withTenant(
      supabase.from('products').select('id, name, current_stock, reorder_level, prix_achat, unit_price, date_peremption'),
      req.tenantId
    );
    if (productError) throw productError;

    const totalStockValue = allProducts.reduce((sum, p) => sum + (p.current_stock || 0) * (p.prix_achat || 0), 0);
    const totalStockSellValue = allProducts.reduce((sum, p) => sum + (p.current_stock || 0) * (p.unit_price || 0), 0);
    const totalStockQuantity = allProducts.reduce((sum, p) => sum + (p.current_stock || 0), 0);
    const nbMedicaments = allProducts.length;
    const nbMedicamentsEnStock = allProducts.filter(p => (p.current_stock || 0) > 0).length;
    const stockAlerts = allProducts.filter(p => (p.current_stock || 0) <= (p.reorder_level || 0));
    const now2 = new Date();
    const peremptionAlerts = allProducts.filter(p => p.date_peremption).map(p => {
      const exp = new Date(p.date_peremption);
      const diffDays = Math.floor((exp - now2) / (24 * 3600 * 1000));
      return { ...p, diffDays };
    }).filter(p => p.diffDays <= 30).sort((a, b) => a.diffDays - b.diffDays);

    res.json({ success: true, data: { caJour, nbVentesJour, paymentStats, totalStockValue, totalStockSellValue, margePotentielle: totalStockSellValue - totalStockValue, totalStockQuantity, nbMedicaments, nbMedicamentsEnStock, stockAlerts, peremptionAlerts, products: allProducts, date: startOfDay.toISOString().split('T')[0] } });
  } catch (error) { console.error('Erreur dashboard:', error); res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// PRODUITS
// =============================================
app.get('/api/products', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { search } = req.query;
    let query = withTenant(supabase.from('products').select('*').order('name', { ascending: true }), req.tenantId);
    if (search) query = query.ilike('name', `%${search}%`);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/products', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, dci, dosage, forme,
      current_stock, reorder_level,
      prix_achat, unit_price, date_peremption,
      laboratoire, lot, description,
    } = req.body;

    if (!name) return res.status(400).json({ success: false, error: 'Nom requis' });

    const { data, error } = await supabase.from('products').insert({
      name,
      dci: dci || null,
      dosage: dosage || null,
      forme: forme || null,
      laboratoire: laboratoire || null,
      lot: lot || null,
      description: description || null,
      current_stock: current_stock || 0,
      reorder_level: reorder_level || 10,
      prix_achat: prix_achat || 0,
      unit_price: unit_price || 0,
      date_peremption: date_peremption || null,
      tenant_id: req.tenantId,
    }).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/products/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data, error } = await withTenant(supabase.from('products').select('*').eq('id', req.params.id), req.tenantId).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Produit introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.put('/api/products/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, dci, dosage, forme,
      current_stock, reorder_level,
      prix_achat, unit_price, date_peremption,
      laboratoire, lot, description,
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (dci !== undefined) updateData.dci = dci;
    if (dosage !== undefined) updateData.dosage = dosage;
    if (forme !== undefined) updateData.forme = forme;
    if (laboratoire !== undefined) updateData.laboratoire = laboratoire;
    if (lot !== undefined) updateData.lot = lot;
    if (description !== undefined) updateData.description = description;
    if (current_stock !== undefined) updateData.current_stock = current_stock;
    if (reorder_level !== undefined) updateData.reorder_level = reorder_level;
    if (prix_achat !== undefined) updateData.prix_achat = prix_achat;
    if (unit_price !== undefined) updateData.unit_price = unit_price;
    if (date_peremption !== undefined) updateData.date_peremption = date_peremption;

    const { data, error } = await withTenant(supabase.from('products').update(updateData).eq('id', req.params.id), req.tenantId).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Produit introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.delete('/api/products/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { error } = await withTenant(supabase.from('products').delete().eq('id', req.params.id), req.tenantId);
    if (error) throw error;
    res.json({ success: true });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// MOUVEMENTS — ✅ VERSION CORRIGÉE
// =============================================
app.post('/api/movement', authenticateToken, resolveTenant, async (req, res) => {
  try {
    // ─── 1. Payload : accepter plusieurs alias (FR/EN)
    const {
      product_id, productId, produit,
      quantity, quantite,
      movement_type, type,
      cooperant_id, reference_id, reason,
      lot, date_peremption,
    } = req.body;

    const pid = product_id || productId || produit;
    const qty = Number(quantity ?? quantite);
    const mtRaw = movement_type || type;

    if (!pid || !Number.isFinite(qty) || qty <= 0 || !mtRaw) {
      return res.status(400).json({
        success: false,
        error: 'Champs requis manquants ou invalides : product_id, quantity (>0), movement_type',
        received: { product_id: pid, quantity: qty, movement_type: mtRaw },
      });
    }

    // ─── 2. Normaliser movement_type (français → anglais)
    const TYPE_MAP = {
      entree: 'supplier_in',
      'entrée': 'supplier_in',
      approvisionnement: 'supplier_in',
      sortie: 'retail_sale',
      vente: 'retail_sale',
      retour: 'cooperant_return',
      ajustement: 'stock_loss',
      perte: 'stock_loss',
    };
    const mt = TYPE_MAP[String(mtRaw).toLowerCase()] || mtRaw;

    const TYPES_NEGATIFS = ['cooperant_take', 'retail_sale', 'stock_loss'];
    const TYPES_POSITIFS = ['cooperant_return', 'supplier_in'];

    if (!TYPES_NEGATIFS.includes(mt) && !TYPES_POSITIFS.includes(mt)) {
      return res.status(400).json({
        success: false,
        error: `Type de mouvement invalide : "${mtRaw}". Types acceptés : entree, sortie, retour, ajustement, supplier_in, cooperant_return, cooperant_take, retail_sale, stock_loss`,
      });
    }

    // ─── 3. Lire le produit (maybeSingle pour éviter le crash)
    const { data: product, error: productError } = await withTenant(
      supabase.from('products').select('id, current_stock, lot, date_peremption').eq('id', pid),
      req.tenantId
    ).maybeSingle();

    if (productError) {
      console.error('[movement] SELECT product:', productError);
      return res.status(500).json({ success: false, error: productError.message, details: productError.details });
    }
    if (!product) {
      return res.status(404).json({
        success: false,
        error: `Produit ${pid} introuvable pour ce tenant`,
      });
    }

    // ─── 4. Calculer le nouveau stock
    const currentStock = product.current_stock || 0;
    let quantityChange;
    let newStock;

    if (TYPES_NEGATIFS.includes(mt)) {
      if (currentStock < qty) {
        return res.status(400).json({
          success: false,
          error: `Stock insuffisant : ${currentStock} disponible(s), ${qty} demandé(s)`,
        });
      }
      quantityChange = -Math.abs(qty);
      newStock = currentStock - Math.abs(qty);
    } else {
      quantityChange = Math.abs(qty);
      newStock = currentStock + Math.abs(qty);
    }

    // ─── 5. tourNumber (uniquement pour coopérants)
    let tourNumber = null;
    if (mt === 'cooperant_take' || mt === 'cooperant_return') {
      const { data: lastTake } = await withTenant(
        supabase
          .from('stock_movements')
          .select('tour_number')
          .eq('cooperant_id', cooperant_id)
          .eq('product_id', pid)
          .eq('movement_type', 'cooperant_take')
          .order('tour_number', { ascending: false })
          .limit(1),
        req.tenantId
      );
      const lastTour = lastTake && lastTake.length > 0 ? (lastTake[0].tour_number || 0) : 0;
      tourNumber = mt === 'cooperant_take' ? lastTour + 1 : lastTour;
    }

    // ─── 6. UPDATE produit (avec lot + date_peremption si fournis)
    const productUpdate = { current_stock: newStock };
    if (lot) productUpdate.lot = lot;
    if (date_peremption) productUpdate.date_peremption = date_peremption;

    const { error: updateError } = await withTenant(
      supabase.from('products').update(productUpdate).eq('id', pid),
      req.tenantId
    );
    if (updateError) {
      console.error('[movement] UPDATE product:', updateError);
      return res.status(500).json({ success: false, error: updateError.message, details: updateError.details });
    }

    // ─── 7. INSERT stock_movements SANS .single() (le fix principal)
    const { data: movementArr, error: moveError } = await supabase
      .from('stock_movements')
      .insert({
        product_id: pid,
        quantity_change: quantityChange,
        movement_type: mt,
        cooperant_id: cooperant_id || null,
        reference_id: reference_id || null,
        reason: reason || '',
        tour_number: tourNumber,
        tenant_id: req.tenantId,
      })
      .select();

    if (moveError) {
      console.error('[movement] INSERT stock_movements:', {
        message: moveError.message,
        details: moveError.details,
        hint: moveError.hint,
        code: moveError.code,
      });
      return res.status(500).json({
        success: false,
        error: moveError.message,
        details: moveError.details,
        hint: moveError.hint,
        code: moveError.code,
      });
    }

    const movement = movementArr?.[0] || null;

    if (!movement) {
      console.warn('[movement] INSERT a réussi mais aucune ligne retournée — RLS sur stock_movements ?');
      return res.status(500).json({
        success: false,
        error: 'Mouvement inséré mais non retourné par Supabase. Vérifiez les policies RLS sur "stock_movements" (SELECT + INSERT).',
      });
    }

    return res.json({ success: true, data: movement });
  } catch (error) {
    console.error('Erreur mouvement:', error);
    return res.status(500).json({
      success: false,
      error: error.message,
      details: error.details,
      hint: error.hint,
      code: error.code,
    });
  }
});

app.put('/api/movement/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { quantity_change } = req.body;
    if (quantity_change === undefined) return res.status(400).json({ success: false, error: 'La quantité change est requise' });
    const { data, error } = await withTenant(
      supabase.from('stock_movements').update({ quantity_change }).eq('id', req.params.id),
      req.tenantId
    ).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Mouvement introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/movements', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { cooperant_id, start_date, end_date, movement_type } = req.query;
    let query = withTenant(supabase.from('stock_movements').select('*').order('created_at', { ascending: false }), req.tenantId);
    if (cooperant_id) query = query.eq('cooperant_id', cooperant_id);
    if (movement_type) query = query.eq('movement_type', movement_type);
    if (start_date) query = query.gte('created_at', `${start_date}T00:00:00`);
    if (end_date) query = query.lte('created_at', `${end_date}T23:59:59`);
    const { data: movements, error } = await query;
    if (error) throw error;
    const productIds = [...new Set(movements.map(m => m.product_id).filter(Boolean))];
    const cooperantIds = [...new Set(movements.map(m => m.cooperant_id).filter(Boolean))];
    const [productsRes, sellersRes] = await Promise.all([
      productIds.length ? withTenant(supabase.from('products').select('id, name, unit_price, dci, dosage').in('id', productIds), req.tenantId) : { data: [] },
      cooperantIds.length ? withTenant(supabase.from('sellers').select('id, name').in('id', cooperantIds), req.tenantId) : { data: [] },
    ]);
    const productMap = Object.fromEntries((productsRes.data || []).map(p => [p.id, p]));
    const sellerMap = Object.fromEntries((sellersRes.data || []).map(s => [s.id, s]));
    const result = movements.map(m => ({ ...m, product: productMap[m.product_id] || null, cooperant: sellerMap[m.cooperant_id] || null }));
    res.json({ success: true, data: result });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// 🔥 Alias pour le frontend (syncService.js) — même logique que /api/movements
app.get('/api/stock-movements', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { cooperant_id, start_date, end_date, movement_type } = req.query;
    let query = withTenant(supabase.from('stock_movements').select('*').order('created_at', { ascending: false }), req.tenantId);
    if (cooperant_id) query = query.eq('cooperant_id', cooperant_id);
    if (movement_type) query = query.eq('movement_type', movement_type);
    if (start_date) query = query.gte('created_at', `${start_date}T00:00:00`);
    if (end_date) query = query.lte('created_at', `${end_date}T23:59:59`);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/stock/daily', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    const startISO = start.toISOString(); const endISO = end.toISOString();
    const { data: products, error: productError } = await withTenant(supabase.from('products').select('id, name, current_stock, reorder_level, dci, dosage, forme'), req.tenantId);
    if (productError) throw productError;
    const { data: movements, error: moveError } = await withTenant(supabase.from('stock_movements').select('product_id, quantity_change, movement_type, created_at').gte('created_at', startISO).lt('created_at', endISO), req.tenantId);
    if (moveError) throw moveError;
    const productStats = {};
    products.forEach(p => { productStats[p.id] = { id: p.id, name: p.name, dci: p.dci, dosage: p.dosage, forme: p.forme, current_stock: p.current_stock, reorder_level: p.reorder_level, entries: 0, exits: 0 }; });
    movements.forEach(m => {
      const pid = m.product_id; if (!productStats[pid]) return;
      const qty = Math.abs(m.quantity_change); const type = m.movement_type;
      if (type === 'supplier_in' || type === 'cooperant_return') productStats[pid].entries += qty;
      else if (type === 'cooperant_take' || type === 'retail_sale' || type === 'stock_loss') productStats[pid].exits += qty;
    });
    const result = Object.values(productStats).map(p => { const initialStock = p.current_stock - p.entries + p.exits; return { ...p, initialStock: Math.max(initialStock, 0), finalStock: p.current_stock }; });
    res.json({ success: true, data: result });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// 🔥 SELLERS (coopérants + fournisseurs)
// =============================================
app.get('/api/sellers', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data, error } = await withTenant(
      supabase.from('sellers').select('*').order('name', { ascending: true }),
      req.tenantId
    );
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/sellers/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data, error } = await withTenant(
      supabase.from('sellers').select('*').eq('id', req.params.id),
      req.tenantId
    ).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Vendeur introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/sellers', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, phone, email,
      address, adresse,
      commission_rate, active,
      contact_person,
    } = req.body;

    if (!name) return res.status(400).json({ success: false, error: 'Nom requis' });

    const finalAddress = address !== undefined ? address : (adresse !== undefined ? adresse : null);

    const { data, error } = await supabase.from('sellers').insert({
      name,
      phone: phone || null,
      email: email || null,
      address: finalAddress,
      contact_person: contact_person || null,
      commission_rate: commission_rate || 0,
      active: active !== undefined ? active : true,
      tenant_id: req.tenantId,
    }).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.put('/api/sellers/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, phone, email,
      address, adresse,
      commission_rate, active,
      contact_person,
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (email !== undefined) updateData.email = email;
    if (address !== undefined) updateData.address = address;
    else if (adresse !== undefined) updateData.address = adresse;
    if (contact_person !== undefined) updateData.contact_person = contact_person;
    if (commission_rate !== undefined) updateData.commission_rate = commission_rate;
    if (active !== undefined) updateData.active = active;

    const { data, error } = await withTenant(
      supabase.from('sellers').update(updateData).eq('id', req.params.id),
      req.tenantId
    ).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Vendeur introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.delete('/api/sellers/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { error } = await withTenant(
      supabase.from('sellers').delete().eq('id', req.params.id),
      req.tenantId
    );
    if (error) throw error;
    res.json({ success: true });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// 🔥 CLIENTS — CRUD complet
// =============================================
app.get('/api/clients', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { search } = req.query;
    let query = withTenant(
      supabase.from('clients').select('*').order('name', { ascending: true }),
      req.tenantId
    );
    if (search) query = query.ilike('name', `%${search}%`);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/clients/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data, error } = await withTenant(
      supabase.from('clients').select('*').eq('id', req.params.id),
      req.tenantId
    ).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Client introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/clients', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, phone, email, address, notes,
      credit_balance, mutuelle, date_naissance,
    } = req.body;

    if (!name) return res.status(400).json({ success: false, error: 'Nom requis' });

    const { data, error } = await supabase.from('clients').insert({
      name,
      phone: phone || null,
      email: email || null,
      address: address || null,
      notes: notes || null,
      credit_balance: credit_balance || 0,
      mutuelle: mutuelle || null,
      date_naissance: date_naissance || null,
      tenant_id: req.tenantId,
    }).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.put('/api/clients/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const {
      name, phone, email, address, notes,
      credit_balance, mutuelle, date_naissance,
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;
    if (email !== undefined) updateData.email = email;
    if (address !== undefined) updateData.address = address;
    if (notes !== undefined) updateData.notes = notes;
    if (credit_balance !== undefined) updateData.credit_balance = credit_balance;
    if (mutuelle !== undefined) updateData.mutuelle = mutuelle;
    if (date_naissance !== undefined) updateData.date_naissance = date_naissance;

    const { data, error } = await withTenant(
      supabase.from('clients').update(updateData).eq('id', req.params.id),
      req.tenantId
    ).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Client introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.delete('/api/clients/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { error } = await withTenant(
      supabase.from('clients').delete().eq('id', req.params.id),
      req.tenantId
    );
    if (error) throw error;
    res.json({ success: true });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// VENTES
// =============================================
app.post('/api/sale', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { client_id, total_amount, payment_method, note, operator_id, sale_type } = req.body;
    if (!total_amount) return res.status(400).json({ success: false, error: 'Montant total requis' });
    const { data: sale, error } = await supabase.from('sales').insert({ client_id: client_id || null, operator_id: operator_id || null, total_amount: parseFloat(total_amount), payment_method: payment_method || 'cash', note: note || null, sale_type: sale_type || 'medicament', sale_date: new Date().toISOString(), tenant_id: req.tenantId }).select().single();
    if (error) throw error;
    res.json({ success: true, data: sale });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/sales', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { start_date, end_date, client_id } = req.query;
    let query = withTenant(supabase.from('sales').select('*').order('sale_date', { ascending: false }), req.tenantId);
    if (client_id) query = query.eq('client_id', client_id);
    if (start_date) query = query.gte('sale_date', `${start_date}T00:00:00`);
    if (end_date) query = query.lte('sale_date', `${end_date}T23:59:59`);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// CAISSE
// =============================================
app.get('/api/cash/transactions', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    let query = withTenant(supabase.from('cash_transactions').select('*').order('transaction_date', { ascending: true }), req.tenantId);
    if (start_date) query = query.gte('transaction_date', `${start_date}T00:00:00`);
    if (end_date) query = query.lte('transaction_date', `${end_date}T23:59:59`);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/cash/transaction', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { type, category, description, amount, payment_method, transaction_date } = req.body;
    if (!type || !category || !amount) return res.status(400).json({ success: false, error: 'Champs requis manquants' });
    const { data, error } = await supabase.from('cash_transactions').insert({ type, category, description: description || '', amount: parseFloat(amount), payment_method: payment_method || 'cash', transaction_date: transaction_date || new Date().toISOString(), tenant_id: req.tenantId }).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// USERS
// =============================================
app.get('/api/users', authenticateToken, resolveTenant, async (req, res) => {
  try {
    let query = supabase.from('users').select('id, email, username, full_name, role, active, permissions, last_login, created_at, tenant_id').order('created_at', { ascending: false });
    if (req.user.role !== 'super_admin') query = query.eq('tenant_id', req.tenantId);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/users', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { email, password, full_name, role, permissions } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, error: 'Identifiant et mot de passe requis' });
    if (role === 'super_admin' && req.user.role !== 'super_admin') return res.status(403).json({ success: false, error: 'Interdit' });
    const username = email.split('@')[0].toLowerCase().trim();
    if (!username) return res.status(400).json({ success: false, error: 'Nom d’utilisateur invalide' });
    const { data: tenant } = await supabase.from('tenants').select('slug').eq('id', req.tenantId).maybeSingle();
    const slug = tenant?.slug || req.user.tenant_slug;
    if (!slug) return res.status(400).json({ success: false, error: 'Tenant introuvable' });
    const loginEmail = `${username}@${slug}`;
    const hashedPassword = await bcrypt.hash(password, 10);
    const { data, error } = await supabase.from('users').insert({ email: loginEmail, username, password: hashedPassword, full_name, role: role || 'user', permissions: permissions || [], tenant_id: req.tenantId }).select().single();
    if (error) throw error;
    delete data.password;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.put('/api/users/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { email, username, full_name, role, active, password, permissions } = req.body;
    const updateData = { full_name, role, active, permissions: permissions || [], updated_at: new Date().toISOString() };
    if (username || email) {
      const newUsername = (username || email).split('@')[0].toLowerCase().trim();
      const { data: tenant } = await supabase.from('tenants').select('slug').eq('id', req.tenantId).maybeSingle();
      const slug = tenant?.slug || req.user.tenant_slug;
      updateData.username = newUsername;
      updateData.email = `${newUsername}@${slug}`;
    }
    if (password) updateData.password = await bcrypt.hash(password, 10);
    let query = supabase.from('users').update(updateData).eq('id', req.params.id);
    if (req.user.role !== 'super_admin') query = query.eq('tenant_id', req.tenantId);
    const { data, error } = await query.select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Utilisateur introuvable' });
    delete data.password;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.delete('/api/users/:id', authenticateToken, resolveTenant, async (req, res) => {
  try {
    let query = supabase.from('users').delete().eq('id', req.params.id);
    if (req.user.role !== 'super_admin') query = query.eq('tenant_id', req.tenantId);
    const { error } = await query;
    if (error) throw error;
    res.json({ success: true });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// SETTINGS
// =============================================
app.get('/api/settings', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { data, error } = await withTenant(supabase.from('settings').select('*').order('key', { ascending: true }), req.tenantId);
    if (error) throw error;
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.put('/api/settings/:key', authenticateToken, resolveTenant, async (req, res) => {
  try {
    const { value } = req.body;
    if (value === undefined) return res.status(400).json({ success: false, error: 'Valeur requise' });
    const { data, error } = await withTenant(supabase.from('settings').update({ value, updated_at: new Date().toISOString() }).eq('key', req.params.key), req.tenantId).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Paramètre introuvable' });
    res.json({ success: true, data });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// =============================================
// AUTH - Login / Me avec règle nom@slug
// =============================================
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, error: 'Identifiant et mot de passe requis' });

    // ---- Branche super admin ----
    if (email.trim().toLowerCase() === 'super@system.com') {
      const { data: user, error } = await supabase
        .from('users')
        .select('id, email, username, full_name, role, active, password, permissions, tenant_id')
        .eq('email', 'super@system.com')
        .maybeSingle();

      if (error || !user) return res.status(401).json({ success: false, error: 'Identifiants incorrects' });
      if (!user.active) return res.status(401).json({ success: false, error: 'Compte désactivé' });

      const ok = await safeComparePassword(password, user.password);
      if (!ok) return res.status(401).json({ success: false, error: 'Identifiants incorrects' });

      await supabase.from('users').update({ last_login: new Date().toISOString() }).eq('id', user.id);
      const token = jwt.sign(
        { id: user.id, email: user.email, role: 'super_admin', tenant_id: null, tenant_slug: null },
        JWT_SECRET,
        { expiresIn: '24h' }
      );
      delete user.password;
      return res.json({ success: true, token, user: { ...user, tenant: null } });
    }

    // ---- Branche utilisateur normal : username@slug ----
    const parts = email.trim().toLowerCase().split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return res.status(401).json({ success: false, error: 'Utilisez le format nom@pharmacie. Ex: admin@frasah' });
    }
    const [username, slug] = parts;

    const { data: tenant } = await supabase.from('tenants').select('id, nom, slug, statut').eq('slug', slug).maybeSingle();
    if (!tenant) return res.status(401).json({ success: false, error: `Pharmacie @${slug} introuvable` });
    if (tenant.statut !== 'actif') return res.status(403).json({ success: false, error: 'Pharmacie désactivée, contactez l\'administrateur' });

    const { data: user, error } = await supabase
      .from('users')
      .select('id, email, username, full_name, role, active, password, permissions, tenant_id')
      .eq('username', username)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (error || !user) return res.status(401).json({ success: false, error: `Utilisateur ${username} introuvable dans ${tenant.nom}` });
    if (!user.active) return res.status(401).json({ success: false, error: 'Compte désactivé' });

    const ok = await safeComparePassword(password, user.password);
    if (!ok) return res.status(401).json({ success: false, error: 'Identifiants incorrects' });

    await supabase.from('users').update({ last_login: new Date().toISOString() }).eq('id', user.id);
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, tenant_id: tenant.id, tenant_slug: tenant.slug },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    delete user.password;
    res.json({ success: true, token, user: { ...user, tenant } });
  } catch (error) {
    console.error('Erreur login:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const { data: user, error } = await supabase.from('users').select('id, email, username, full_name, role, active, permissions, tenant_id').eq('id', req.user.id).maybeSingle();
    if (error || !user) return res.status(401).json({ success: false, error: 'Utilisateur introuvable' });
    let tenant = null;
    if (user.tenant_id) {
      const { data: t } = await supabase.from('tenants').select('id, nom, slug, statut').eq('id', user.tenant_id).maybeSingle();
      tenant = t;
    }
    res.json({ success: true, user: { ...user, tenant } });
  } catch (error) { res.status(401).json({ success: false, error: 'Token invalide' }); }
});

export default app;

// =============================================
// 🔧 FIX : démarrage serveur
// =============================================
const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (!isServerlessEarly) {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`🚀 Backend multitenant démarré sur http://localhost:${PORT}`));
} else {
  console.log('🚀 Mode serverless — export default app activé');
}