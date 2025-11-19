import { useEffect, useState } from "react";
import client from "../api/client";

export default function RetailerPurchases() {
  const [rows, setRows] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState({ open: false, br: null, bid: null, loading: false, error: null });

  const load = async () => {
    setLoading(true);
    try {
      const res = await client.get("/bulk-requests/mine/");
      const data = Array.isArray(res.data) ? res.data : res.data.results ?? [];
      setRows(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => { loadMaterials(); }, []);

  const loadMaterials = async () => {
    try {
      const res = await client.get('/catalog/');
      const data = Array.isArray(res.data) ? res.data : res.data.results ?? [];
      setMaterials(data.map(m => ({ id: m.id, title: m.title, sku: m.sku, price: Number(m.price_retail ?? m.price_wholesale ?? m.min_price ?? 0), unit: m.unit })));
    } catch (e) {
      console.error('Failed to load materials', e);
    }
  };

  const openBuy = async (br) => {
    if (!br.accepted_bid) return alert('No accepted offer for this request');
    setModal({ open: true, br, bid: null, loading: true, error: null });
    try {
      const { data } = await client.get(`/bids/${br.accepted_bid}/`);
      setModal({ open: true, br, bid: data, loading: false, error: null });
    } catch (e) {
      console.error(e);
      setModal({ open: true, br, bid: null, loading: false, error: 'Failed to load bid' });
    }
  };

  const close = () => setModal({ open: false, br: null, bid: null, loading: false, error: null });

  // Quick order modal state
  const [quick, setQuick] = useState({ open: false, material: null, qty: 1, loading: false, error: null });

  const openQuickOrder = (m) => setQuick({ open: true, material: m, qty: 1, loading: false, error: null });

  const closeQuick = () => setQuick({ open: false, material: null, qty: 1, loading: false, error: null });

  const placeQuickOrder = async (addr, qty) => {
    if (!quick.material) return;
    try {
      setQuick(q => ({ ...q, loading: true }));
      // create cart item
      const cartRes = await client.post('/cart/', { material: quick.material.id, qty: Number(qty || quick.qty || 1) });
      const cartItemId = cartRes.data.id;
      // checkout
      const checkoutPayload = { address: addr, cart_item_ids: [cartItemId], payment_method: 'cod' };
      const orderRes = await client.post('/orders/checkout/', checkoutPayload);
      alert('Order placed — id: ' + orderRes.data.id);
      closeQuick();
      await load();
    } catch (e) {
      console.error('Quick order failed', e);
      alert(e?.response?.data?.detail || e.message || 'Failed to place order');
      setQuick(q => ({ ...q, loading: false }));
    }
  };

  const buy = async (address) => {
    // 1) add cart item
    try {
      const cartRes = await client.post('/cart/', { material: modal.br.material, qty: modal.br.qty });
      const cartItemId = cartRes.data.id;
      // 2) checkout
      const checkoutPayload = { address, cart_item_ids: [cartItemId], payment_method: 'cod' };
      const orderRes = await client.post('/orders/checkout/', checkoutPayload);
      alert('Purchase placed — order id: ' + orderRes.data.id);
      close();
      await load();
    } catch (e) {
      console.error('Buy failed', e);
      alert(e?.response?.data?.detail || e.message || 'Failed to place purchase');
    }
  };

  if (loading) return <div style={{ padding: 16 }}>Loading…</div>;

  return (
    <div style={{ padding: 16 }}>
      <h1>Retailer Purchases</h1>
      <p>Buy accepted offers from wholesalers and convert them into orders to sell to your customers.</p>

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
        <thead>
          <tr>
            <th>#</th>
            <th>Material</th>
            <th>Qty</th>
            <th>Offer</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(br => (
            <tr key={br.id} style={{ borderTop: '1px solid #eee' }}>
              <td style={{ padding: 8 }}>{br.id}</td>
              <td style={{ padding: 8 }}>{br.material_title} ({br.material_sku})</td>
              <td style={{ padding: 8 }}>{br.qty}</td>
              <td style={{ padding: 8 }}>{br.accepted_bid ? 'Available' : '—'}</td>
              <td style={{ padding: 8 }}>{br.status}</td>
              <td style={{ padding: 8 }}>
                {br.accepted_bid ? (
                  <button onClick={() => openBuy(br)} style={{ padding: '6px 10px' }}>Buy from Wholesaler</button>
                ) : (
                  <span style={{ color: '#666' }}>No offer</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {modal.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background: 'white', padding: 20, borderRadius: 8, width: 640 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Buy BR #{modal.br.id} from Supplier</h3>
              <button onClick={close} style={{ padding: 6 }}>Close</button>
            </div>
            {modal.loading ? (
              <div style={{ padding: 12 }}>Loading…</div>
            ) : modal.error ? (
              <div style={{ color: 'red', padding: 12 }}>{modal.error}</div>
            ) : (
              <div>
                <div style={{ marginTop: 12 }}><b>Supplier:</b> {modal.bid?.supplier_name || '—'}</div>
                <div style={{ marginTop: 8 }}><b>Unit price:</b> {modal.bid ? Number(modal.bid.unit_price).toLocaleString() : '—'}</div>
                <div style={{ marginTop: 12 }}>
                  <h4>Shipping / Billing Address</h4>
                  <AddressForm onSubmit={buy} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick order browse */}
      <div style={{ marginTop: 28 }}>
        <h2>Quick Orders — Browse Materials</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginTop: 12 }}>
          {materials.map(m => (
            <div key={m.id} style={{ border: '1px solid #eee', padding: 12, borderRadius: 8 }}>
              <div style={{ fontWeight: 700 }}>{m.title}</div>
              <div style={{ fontSize: 12, color: '#666' }}>{m.sku}</div>
              <div style={{ marginTop: 8 }}>PKR {Number(m.price).toLocaleString()} <span style={{ color: '#666' }}>/ {m.unit}</span></div>
              <div style={{ marginTop: 12 }}>
                <button onClick={() => openQuickOrder(m)} style={{ padding: '6px 10px' }}>Quick Order</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {quick.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background: 'white', padding: 20, borderRadius: 8, width: 640 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Quick Order — {quick.material?.title}</h3>
              <button onClick={closeQuick} style={{ padding: 6 }}>Close</button>
            </div>
            <div style={{ marginTop: 12 }}>
              <div style={{ marginBottom: 8 }}><b>Unit price:</b> PKR {Number(quick.material?.price || 0).toLocaleString()} / {quick.material?.unit}</div>
              <QuickOrderForm initialQty={quick.qty} loading={quick.loading} onCancel={closeQuick} onSubmit={placeQuickOrder} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AddressForm({ onSubmit }) {
  const [addr, setAddr] = useState({ line1: '', city: '', state: '', zip: '', phone: '' });
  const submit = (e) => {
    e.preventDefault();
    if (!addr.line1 || !addr.city || !addr.phone) return alert('Please fill address fields');
    onSubmit(addr);
  };
  return (
    <form onSubmit={submit} style={{ marginTop: 8 }}>
      <div style={{ display: 'grid', gap: 8 }}>
        <input placeholder="Address line 1" value={addr.line1} onChange={e=>setAddr({...addr, line1: e.target.value})} />
        <input placeholder="City" value={addr.city} onChange={e=>setAddr({...addr, city: e.target.value})} />
        <input placeholder="State" value={addr.state} onChange={e=>setAddr({...addr, state: e.target.value})} />
        <input placeholder="ZIP" value={addr.zip} onChange={e=>setAddr({...addr, zip: e.target.value})} />
        <input placeholder="Phone" value={addr.phone} onChange={e=>setAddr({...addr, phone: e.target.value})} />
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" style={{ padding: '8px 12px' }}>Place Purchase</button>
        </div>
      </div>
    </form>
  );
}
