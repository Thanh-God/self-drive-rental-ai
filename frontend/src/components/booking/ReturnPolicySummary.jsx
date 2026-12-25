import { money, dateTime } from '../common/PageKit';
import { PRICE_FIELDS } from '../../utils/surcharges';

export default function ReturnPolicySummary({ policy }) {
  if (!policy) return null;
  return <section className="mt-4 space-y-2 text-sm" aria-label="Chính sách trả xe đã lưu">
    <h3 className="font-semibold">Chính sách trả xe sớm/muộn</h3>
    <p>{policy.terms.text}</p>
    <p>Giá/ngày dùng tính vượt hạn: <strong>{money(policy.terms.dailyPriceVnd)}</strong>, theo ngày Việt Nam.</p>
    {policy.terms.surcharges && <div>
      <h3 className="font-semibold">Phụ phí khi trả xe</h3>
      <dl className="receipt">{PRICE_FIELDS.filter(([key]) => policy.terms.surcharges[key]).map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{money(policy.terms.surcharges[key])}</dd></div>)}</dl>
      <p>Chỉ thu khi có phát sinh và có căn cứ. Trả dư nhiên liệu không hoàn tiền; bạn được không đồng ý từng khoản trước khi đơn hoàn tất.</p>
    </div>}
    {policy.acceptedAt && <p>Đã xác nhận đã đọc lúc {dateTime(policy.acceptedAt)}. Xác nhận này không phải chữ ký hợp đồng.</p>}
  </section>;
}
