import { useEffect, useState } from "react";
import client from "../api/client";

export default function Inventory() {
  const [materials, setMaterials] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      setError(null);
      // Try the admin-facing materials list first. If that fails due to auth,
      // fallback to the public catalog endpoint.
      let mRes = null;
      try {
        mRes = await client.get("/materials/");
      } catch (err) {
        // If 401/403, try public catalog
        const status = err?.response?.status;
        if (status === 401 || status === 403) {
          try {
            mRes = await client.get("/catalog/");
          } catch (err2) {
            // fall through to error handler below
            throw err2;
          }
        } else {
          throw err;
        }
      }

      // Alerts endpoint requires admin; if we get 403/401 ignore and show none.
      let aRes = null;
      try {
        aRes = await client.get("/inventory/alerts/");
      } catch (err) {
        const status = err?.response?.status;
        if (status === 401 || status === 403) {
          aRes = { data: [] };
        } else {
          // non-auth error -> surface it but keep going
          console.warn("Alerts load error", err);
          aRes = { data: [] };
        }
      }

      const m = mRes;
      const a = aRes;

      // DRF default pagination returns { count, next, previous, results }
      const matList = Array.isArray(m.data) ? m.data : m.data.results || [];
      const alertList = Array.isArray(a.data) ? a.data : a.data.results || [];

      setMaterials(matList);
      setAlerts(alertList);
    } catch (e) {
      console.error("Inventory load error", e);
      const status = e?.response?.status;
      const detail = e?.response?.data || e.message || String(e);
      setError(`Failed to load materials (${status || "error"}): ${JSON.stringify(detail)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const adjust = async (id, delta) => {
    try {
      await client.post(`/materials/${id}/adjust_stock/`, { delta });
      await load();
    } catch (e) {
      console.error("Adjust stock failed", e);
      setError("Failed to adjust stock");
    }
  };

  const resolveAlert = async (id) => {
    try {
      await client.patch(`/inventory/alerts/${id}/resolve/`);
      await load();
    } catch (e) {
      console.error("Resolve alert failed", e);
      setError("Failed to resolve alert");
    }
  };

  if (loading) return <div style={{ padding: 16 }}>Loading…</div>;

  if (error) return <div style={{ padding: 16, color: "#b00020" }}>{error}</div>;

  return (
    <div style={{ padding: 16, display: "grid", gridTemplateColumns: "1fr 360px", gap: 16 }}>
      <div>
        <h1>Inventory</h1>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th align="left">Material</th>
              <th>SKU</th>
              <th>Unit</th>
              <th>Stock</th>
              <th>Min</th>
              <th>Adjust</th>
            </tr>
          </thead>
          <tbody>
            {materials.map(m => (
              <tr key={m.id} style={{ borderTop: "1px solid #eee" }}>
                <td align="left">{m.title}</td>
                <td align="center">{m.sku}</td>
                <td align="center">{m.unit}</td>
                <td align="center" style={{ color: m.stock_qty <= m.min_stock ? "#b00020" : "inherit" }}>
                  {m.stock_qty}
                </td>
                <td align="center">{m.min_stock}</td>
                <td align="center">
                  <button onClick={() => adjust(m.id, +5)}>+5</button>{" "}
                  <button onClick={() => adjust(m.id, -5)}>-5</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h2>Low-Stock Alerts</h2>
        {alerts.length === 0 ? <p>No open alerts.</p> : (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {alerts.map(a => (
              <li key={a.id} style={{ border: "1px solid #eee", padding: 10, borderRadius: 8, marginBottom: 8 }}>
                <div><b>{a.material_title}</b> <span style={{ color:"#666" }}>({a.material_sku})</span></div>
                <div style={{ fontSize: 12, color:"#b00020" }}>LOW_STOCK • created {new Date(a.created_at).toLocaleString()}</div>
                <button onClick={() => resolveAlert(a.id)} style={{ marginTop: 8 }}>Resolve</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
