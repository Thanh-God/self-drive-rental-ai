import { money } from "../common/PageKit";
import { discountSummary, nextDiscount } from "../../utils/longRental";
import { ratesText, rentRows } from "../../utils/dayRates";

/** Receipt rows of the rent: its days by price, then the long-rental discount when one was given. */
export function RentRows({ price }) {
  const { percent, amount } = price.longRental || {};
  return <>
    {rentRows(price).map((row) => <div key={row.label}><dt>{row.label ? `${row.label}: ` : ""}{row.days} ngày × {money(row.dailyPrice)}</dt><dd>{money(row.amount)}</dd></div>)}
    {percent ? <div><dt>Giảm thuê dài ngày {percent}%</dt><dd>−{money(amount)}</dd></div> : null}
  </>;
}

/** Shown when one or two more days would reach the next discount. `raisedFor` null: the extra days may cost more, so no amount is given. */
export function NextDiscount({ discounts, days, daily, raisedFor }) {
  const next = nextDiscount(discounts, days, daily, raisedFor || undefined);
  if (!next) return null;
  if (raisedFor === null) return <p className="text-sm" role="note">Thuê thêm {next.more} ngày để được giảm {next.percent}% tiền thuê.</p>;
  return <p className="text-sm" role="note">Thuê thêm {next.more} ngày để được giảm {next.percent}%: {next.days} ngày còn {money(next.rent)} tiền thuê.</p>;
}

/** What the price covers and what it does not. Only rules the booking and its contract really apply. */
export function PriceCoverage({ discounts, rates, oneWayFee, heading: Heading = "h2" }) {
  const summary = discountSummary(discounts), raised = ratesText(rates);
  const raisedLine = raised ? <li>{oneWayFee == null ? "" : "Nếu chuyến có: "}{raised}.{rates.weekend && rates.holiday ? " Ngày trùng nhau tính mức cao hơn, không cộng dồn." : ""}</li> : null;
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
          {oneWayFee == null ? null : raisedLine}
        </ul>
      </div>
      <div>
        <Heading>Chưa gồm</Heading>
        <ul>
          <li>Nhiên liệu hoặc pin bạn dùng. Trả xe thiếu so với lúc nhận thì tính theo bảng phụ phí.</li>
          <li>Phí cầu đường, bến bãi, phà và tiền phạt giao thông.</li>
          <li>Vệ sinh khi xe quá bẩn, nếu loại xe có thu.</li>
          {oneWayFee == null ? raisedLine : null}
          {oneWayFee == null ? <li>Phí trả xe khác chi nhánh nhận.</li> : null}
          <li>Tiền sửa khi xe hư hỏng do lỗi của bạn mà bảo hiểm không trả, và tối đa 10 ngày xe nằm xưởng.</li>
          <li>Trả muộn: 110% giá một ngày, không cộng mức cuối tuần, ngày lễ và không áp dụng mức giảm dài ngày.</li>
        </ul>
      </div>
    </section>
  );
}
