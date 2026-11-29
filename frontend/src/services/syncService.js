// src/services/syncService.js - MULTI-TENANT CORRIGÉ
import db from '../db';
import api from './api';

export async function syncProducts() {
  let products = [];
  let prodError = null;
  const endpointsToTry = ['/products', '/stocks', '/inventory', '/products/list'];
  for (const ep of endpointsToTry) {
    try {
      const res = await api.get(ep);
      const data = res.data;
      if (Array.isArray(data)) { products = data; break; }
      else if (Array.isArray(data?.data)) { products = data.data; break; }
      else if (Array.isArray(data?.products)) { products = data.products; break; }
      else if (data?.success === false) { throw new Error(data?.error || 'Erreur backend'); }
    } catch (e) { prodError = e; continue; }
  }
  console.log(`✅ sync products: ${products.length} reçus`);
  if (products.length > 0) {
    await db.products.clear();
    await db.products.bulkPut(products);
  } else if (prodError) throw prodError;
  return products;
}

export async function syncSellers() {
  try {
    const res = await api.get('/sellers');
    if (res.data?.success === false) {
      console.warn('⚠️ Backend sellers:', res.data?.error);
      return await db.sellers.toArray();
    }
    const sellers = Array.isArray(res.data) ? res.data : res.data?.data || res.data?.sellers || [];
    console.log(`✅ sync sellers: ${sellers.length} reçus`);
    await db.sellers.clear();
    if (sellers.length > 0) await db.sellers.bulkPut(sellers);
    return sellers;
  } catch (e) {
    console.warn('sync sellers ignoré:', e.response?.data?.error || e.message);
    return await db.sellers.toArray().catch(() => []);
  }
}

export async function syncClients() {
  try {
    console.log('→ Essai GET /clients - Tenant:', localStorage.getItem('tenant_id'));
    const res = await api.get('/clients');
    if (res.data?.success === false) {
      console.error('❌ Backend /clients refusé:', res.data?.error);
      console.log('➡️ On garde les clients locaux de TA pharmacie, on n’efface rien');
      return await db.clients.toArray();
    }
    const clients = Array.isArray(res.data) ? res.data : res.data?.data || res.data?.clients || [];
    console.log(`✅ sync clients: ${clients.length} reçus pour ce tenant`);
    if (clients.length > 0) {
      await db.clients.clear();
      await db.clients.bulkPut(clients);
    } else {
      console.log('ℹ️ Backend 0 clients pour CE tenant, on garde les locaux');
    }
    return clients;
  } catch (e) {
    console.warn('sync clients ignoré:', e.response?.data?.error || e.message);
    return await db.clients.toArray().catch(() => []);
  }
}

export async function syncMovements() {
  try {
    const res = await api.get('/stock-movements');
    if (res.data?.success === false) return [];
    const movements = Array.isArray(res.data) ? res.data : res.data?.data || res.data?.movements || [];
    console.log(`✅ sync movements: ${movements.length} reçus`);
    if (db.stockMovements) {
      await db.stockMovements.clear();
      if (movements.length > 0) await db.stockMovements.bulkPut(movements);
    }
    return movements;
  } catch (e) { return []; }
}

export async function syncSales() {
  try {
    const res = await api.get('/sales');
    if (res.data?.success === false) return [];
    const sales = Array.isArray(res.data) ? res.data : res.data?.data || res.data?.sales || [];
    console.log(`✅ sync sales: ${sales.length} reçus`);
    if (db.sales) {
      await db.sales.clear();
      if (sales.length > 0) await db.sales.bulkPut(sales);
    }
    return sales;
  } catch (e) { return []; }
}

export async function syncAll() {
  console.log('🔄 syncAll - via BACKEND API - MULTI-TENANT');
  const products = await syncProducts();
  const [sellers, clients, movements, sales] = await Promise.all([
    syncSellers(), syncClients(), syncMovements(), syncSales(),
  ]);
  console.log('✅ syncAll terminé');
  return { products: products.length, sellers: sellers.length, clients: clients.length, movements: movements.length, sales: sales.length };
}

export const checkAndSync = syncAll;
export const syncStocks = syncProducts;
export default syncAll;