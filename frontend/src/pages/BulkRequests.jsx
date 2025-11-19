import { useEffect, useState } from "react";
import client from "../api/client";

export default function BulkRequests() {
  const [rows, setRows] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [form, setForm] = useState({ material: "", qty: "", deadline: "" });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [r, m] = await Promise.all([
      client.get("/bulk-requests/mine/"),
      client.get("/materials/"),
    ]);
    const rowsData = Array.isArray(r.data) ? r.data : r.data.results ?? [];
    const mats = Array.isArray(m.data) ? m.data : m.data.results ?? [];
    setRows(rowsData);
    setMaterials(mats);
    setLoading(false);
  };

  // Bids modal state
  const [bidsModal, setBidsModal] = useState({ open: false, br: null, bids: [], loading: false, error: null });

  const openBids = async (br) => {
    setBidsModal({ open: true, br, bids: [], loading: true, error: null });
    try {
      // fetch all bids visible to this user and filter client-side for this BR
      const res = await client.get('/bids/');
      const bids = Array.isArray(res.data) ? res.data : res.data.results || [];
      const brBids = bids.filter(b => Number(b.bulk_request) === Number(br.id));
      setBidsModal({ open: true, br, bids: brBids, loading: false, error: null });
    } catch (e) {
      setBidsModal({ open: true, br, bids: [], loading: false, error: 'Failed to load bids' });
    }
  };

  const closeBids = () => setBidsModal({ open: false, br: null, bids: [], loading: false, error: null });

  const acceptBid = async (bidId) => {
    if (!confirm('Accept this bid? This will close the bulk request.')) return;
    try {
      await client.patch(`/bids/${bidId}/accept/`);
      await load();
      // refresh modal bids (will likely be empty after accept)
      closeBids();
      alert('Bid accepted');
    } catch (e) {
      console.error('Accept bid failed', e);
      alert(e?.response?.data?.detail || 'Failed to accept bid');
    }
  };

  useEffect(() => { load(); }, []);

  const createBR = async (e) => {
    e.preventDefault();
    await client.post("/bulk-requests/", {
      material: Number(form.material),
      qty: Number(form.qty),
      deadline: form.deadline || null
    });
    setForm({ material: "", qty: "", deadline: "" });
    await load();
  };

  if (loading) return <div style={{ padding: 16 }}>Loading…</div>;

  return (
    <div style={{ padding: 16 }}>
      <h1>My Bulk Requests</h1>

      <form onSubmit={createBR} style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr auto", gap:8, maxWidth:800 }}>
        <select value={form.material} onChange={e=>setForm({...form, material:e.target.value})} required>
          <option value="">Select Material</option>
          {materials.map(m=><option key={m.id} value={m.id}>{m.title} ({m.sku})</option>)}
        </select>
        <input type="number" min="1" placeholder="Qty" value={form.qty} onChange={e=>setForm({...form, qty:e.target.value})} required />
        <input type="date" value={form.deadline} onChange={e=>setForm({...form, deadline:e.target.value})} />
        <button type="submit">Create</button>
      </form>

      <table style={{ width:"100%", borderCollapse:"collapse", marginTop:16 }}>
        <thead>
          <tr>
            <th align="left">#</th>
            <th>Material</th>
            <th>Qty</th>
            <th>Deadline</th>
            <th>Status</th>
            <th>Bids</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(br=>(
            <tr key={br.id} style={{ borderTop:"1px solid #eee" }}>
              <td align="left">{br.id}</td>
              <td align="center">{br.material_title} ({br.material_sku})</td>
              <td align="center">{br.qty}</td>
              <td align="center">{br.deadline || "-"}</td>
              <td align="center">{br.status}</td>
              <td align="center">{br.bids_count}</td>
              <td align="center">
                {br.bids_count > 0 ? (
                  <button onClick={() => openBids(br)} style={{ padding: '6px 10px' }}>View Bids</button>
                ) : (
                  <span style={{ color: '#666' }}>—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Bids Modal */}
      {bidsModal.open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div style={{ background: 'white', padding: 20, borderRadius: 8, width: 720, maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Bids for BR #{bidsModal.br?.id}</h2>
              <button onClick={closeBids} style={{ padding: 6 }}>Close</button>
            </div>
            {bidsModal.loading ? (
              <div>Loading…</div>
            ) : bidsModal.error ? (
              <div style={{ color: 'red' }}>{bidsModal.error}</div>
            ) : bidsModal.bids.length === 0 ? (
              <div>No bids yet.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Supplier</th>
                    <th>Unit Price</th>
                    <th>Note</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {bidsModal.bids.map(b => (
                    <tr key={b.id} style={{ borderTop: '1px solid #eee' }}>
                      <td style={{ padding: 8 }}>{b.id}</td>
                      <td style={{ padding: 8 }}>{b.supplier_name}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>{Number(b.unit_price).toLocaleString()}</td>
                      <td style={{ padding: 8 }}>{b.note || '-'}</td>
                      <td style={{ padding: 8, textAlign: 'center' }}>{b.status}</td>
                      <td style={{ padding: 8, textAlign: 'center' }}>
                        {b.status === 'PENDING' ? (
                          <button onClick={() => acceptBid(b.id)} style={{ padding: '6px 10px' }}>Accept</button>
                        ) : (
                          <span style={{ color: '#666' }}>{b.status}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
