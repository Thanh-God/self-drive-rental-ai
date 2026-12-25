import { Heart } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useVehicleFavorites } from "../../hooks/useVehicleFavorites";
import { searchSuffix } from "../../utils/vehicleSearch";

export function FavoriteToggle({ vehicleId, name }) {
  const { ids, issue, ready, toggle } = useVehicleFavorites();
  const selected = ids.includes(vehicleId);
  return <div><button type="button" className="btn-secondary" disabled={!ready} aria-pressed={selected} aria-label={`${selected ? "Bỏ yêu thích" : "Yêu thích"} ${name}`} onClick={() => toggle(vehicleId)}><Heart size={18} fill={selected ? "currentColor" : "none"} aria-hidden="true" />{selected ? "Đã yêu thích" : "Yêu thích"}</button>{issue ? <p role="status" className="field-error mt-2">{issue}</p> : null}</div>;
}
export default function FavoritesLink({ compact = false }) {
  const [params] = useSearchParams();
  const { ids, ready } = useVehicleFavorites();
  const link = <Link className="btn-secondary" to={`/vehicles/favorites${searchSuffix(params)}`}>Xe yêu thích ({ready ? ids.length : "…"})</Link>;
  return compact ? link : <div className="my-3">{link}<p className="mt-2 text-sm text-muted">Chỉ lưu trên trình duyệt này, tách riêng khách và từng tài khoản. Không đồng bộ thiết bị.</p></div>;
}
