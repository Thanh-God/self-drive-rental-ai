import { money } from "../common/PageKit";
import { discountSummary, nextDiscount } from "../../utils/longRental";

/** Receipt row of the long-rental discount; nothing when none was given. */
export function DiscountRow({ percent, amount }) {
  if (!percent) return null;
  return <div><dt>Giảm thuê dài ngày {percent}%</dt><dd>−{money(amount)}</dd></div>;
}

/** Shown when one or two more days would reach the next discount. */
export function NextDiscount({ discounts, days, daily }) {
  const next = nextDiscount(discounts, days, daily);
  if (!next) return null;
  return <p className="text-sm" role="note">Thuê thêm {next.more} ngày để được giảm {next.percent}%: {next.days} ngày còn {money(next.rent)} tiền thuê.</p>;
}

/** What the price covers and what it does not. Only rules the booking and its contract really apply. */
export function PriceCoverage({ discounts, oneWayFee, heading: Heading = "h2" }) {
  const summary = discountSummary(discounts);
  return (
    <section className="price-coverage" aria-label="Giá thuê gồm những gì">
      <div>
        <Heading>Đã gồm</Heading>
        <ul>
          <li>Bảo hiểm bắt buộc trách nhiệm dân sự và giấy tờ đi kèm xe.</li>
          <li>Không tính thêm tiền theo số km.</li>
          <li>Cọc giữ chỗ 30% tiền thuê, nếu đơn yêu cầu, được trừ vào tiền thuê.</li>
          {oneWayFee > 0 ? <li>Phí trả xe khác chi nhánh.</li> : null}
          {summary ? <li>Thuê dài ngày: {summary}.</li> : null}
        </ul>
      </div>
      <div>
        <Heading>Chưa gồm</Heading>
        <ul>
          <li>Nhiên liệu hoặc pin bạn dùng. Trả xe thiếu so với lúc nhận thì tính theo bảng phụ phí.</li>
          <li>Phí cầu đường, bến bãi, phà và tiền phạt giao thông.</li>
          <li>Vệ sinh khi xe quá bẩn, nếu loại xe có thu.</li>
          {oneWayFee == null ? <li>Phí trả xe khác chi nhánh nhận.</li> : null}
          <li>Tiền sửa khi xe hư hỏng do lỗi của bạn mà bảo hiểm không trả, và tối đa 10 ngày xe nằm xưởng.</li>
          <li>Trả muộn: 110% giá một ngày, không áp dụng mức giảm dài ngày.</li>
        </ul>
      </div>
    </section>
  );
}
