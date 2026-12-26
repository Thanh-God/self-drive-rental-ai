import { dateTime, money } from "../common/PageKit";

// L7 (12/11/2026): contracts issued from terms version contract-2026-11-12 carry numbered articles and the parties,
// vehicle and branch facts copied at issue time. Older contracts have no `articles` and keep the earlier layout.
export function isNumberedContract(doc) {
  return Array.isArray(doc?.articles) && doc.articles.length > 0;
}

const transmissionLabel = (value) => (value === "AUTO" ? "Số tự động" : value === "MANUAL" ? "Số sàn" : value);

function Row({ label, children }) {
  if (children == null || children === "") return null;
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-1 font-medium">{children}</dd>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-6 border-t pt-4" aria-label={title}>
      <h3 className="mb-3 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const notEntered = "Chưa cập nhật";
const day = (value) => (value ? value.split("-").reverse().join("/") : notEntered);
const articleId = (number) => `dieu-${number}`;
function openArticle(event, number) {
  const article = document.getElementById(articleId(number));
  if (!article) return;
  event.preventDefault();
  article.scrollIntoView?.({ block: "start" });
  article.focus({ preventScroll: true });
}

const place = (name, address) => (address ? `${name} — ${address}` : name);

/** Numbered contract body. `formatDate(key, value)` formats startAt/endAt the way the booking pages do. */
export default function ContractDocument({ doc, formatDate, licenseCopy = null, children }) {
  const lessor = doc.lessor || {};
  const license = doc.license;
  const deposit = Number(doc.depositAmount || 0);
  // NV8: a contract reissued for an extension keeps the original remaining rent; the rest of the total is the extra days.
  const extension = doc.remainingRent != null ? Number(doc.total || 0) - deposit - Number(doc.remainingRent) : 0;
  return (
    <div data-testid="contract-document">
      <header className="pb-2 text-center">
        <p className="site-logo document-logo">KDrive</p>
        <h2 className="mt-1 text-xl font-bold">Hợp đồng thuê xe tự lái</h2>
        <p className="mt-2 text-sm text-slate-600">
          Số: <strong data-testid="contract-number">{doc.contractNumber}</strong>
          {doc.issuedAt ? <>, lập lúc {dateTime(doc.issuedAt)}</> : null}
        </p>
      </header>

      {/* CONTRACT-1 (25/12/2026): newer contracts open with the points that matter most and a table of contents. */}
      {doc.highlights?.length ? (
        <Section title="Những điều cần nhớ">
          <ul className="contract-highlights">
            {doc.highlights.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="mt-3 text-sm">Phần này chỉ tóm tắt. Nội dung đầy đủ nằm ở các điều khoản bên dưới.</p>
          <details className="contract-contents no-print">
            <summary>Mục lục {doc.articles.length} điều</summary>
            <ol>
              {doc.articles.map((article) => (
                <li key={article.number}>
                  <a href={`#${articleId(article.number)}`} onClick={(event) => openArticle(event, article.number)}>Điều {article.number}. {article.title}</a>
                </li>
              ))}
            </ol>
          </details>
        </Section>
      ) : null}

      <Section title="Các bên">
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <dl className="space-y-2">
            <p className="font-semibold">Bên cho thuê</p>
            <Row label="Tên">{lessor.name}</Row>
            <Row label="Đại diện">{lessor.representative}</Row>
            <Row label="Địa chỉ giao dịch">{lessor.address}</Row>
            <Row label="Hotline">{lessor.hotline ? `${lessor.hotline}${lessor.sample ? " (số minh họa)" : ""}` : null}</Row>
          </dl>
          <dl className="space-y-2">
            <p className="font-semibold">Bên thuê</p>
            <Row label="Họ tên">{doc.customer}</Row>
            <Row label="Điện thoại">{doc.customerPhone}</Row>
            <Row label="Email">{doc.customerEmail}</Row>
            <Row label="Giấy phép lái xe">{license?.number ? `${license.number}${license.licenseClass ? `, hạng ${license.licenseClass}` : ""}` : null}</Row>
            {doc.secondDriver ? <Row label="Người lái thứ hai">{doc.secondDriver.fullName}, GPLX {doc.secondDriver.licenseNumber}, hạng {doc.secondDriver.licenseClass}</Row> : null}
          </dl>
        </div>
      </Section>

      <Section title="Xe, thời gian và địa điểm">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <Row label="Xe">{doc.vehicle}</Row>
          <Row label="Biển số">{doc.vehiclePlate}</Row>
          <Row label="Số chỗ và hộp số">{doc.vehicleSeats ? `${doc.vehicleSeats} chỗ, ${transmissionLabel(doc.vehicleTransmission)}` : null}</Row>
          {doc.vehiclePapers ? <>
            <Row label="Số khung">{doc.vehicleChassisNumber || notEntered}</Row>
            <Row label="Số máy">{doc.vehicleEngineNumber || notEntered}</Row>
            <Row label="Hạn đăng kiểm">{day(doc.vehicleInspectionExpiresOn)}</Row>
            <Row label="Hạn bảo hiểm bắt buộc">{day(doc.vehicleInsuranceExpiresOn)}</Row>
            <Row label="Giấy tờ giao kèm xe">{doc.vehiclePapers.join("; ")}</Row>
          </> : null}
          <Row label="Ghế trẻ em kèm xe">{doc.childSeats}</Row>
          <Row label="Số ngày thuê">{doc.rentalDays ? `${doc.rentalDays} ngày` : null}</Row>
          <Row label="Nhận xe">{place(doc.pickup, doc.pickupAddress)}</Row>
          <Row label="Trả xe">{place(doc.return, doc.returnAddress)}</Row>
          <Row label="Thời điểm nhận">{doc.startAt ? formatDate("startAt", doc.startAt) : null}</Row>
          <Row label="Thời điểm trả">{doc.endAt ? formatDate("endAt", doc.endAt) : null}</Row>
        </dl>
      </Section>

      <Section title="Giá thuê và thanh toán">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {doc.dailyPrice ? <Row label="Giá thuê một ngày">{money(doc.dailyPrice)}</Row> : null}
          {doc.dayPrices?.surcharge ? <Row label="Tiền thuê theo ngày">{doc.dayPrices.groups.map((group) => <span key={group.label} className="block">{group.label}: {group.days} ngày × {money(group.dailyPrice)} = {money(group.amount)}</span>)}</Row> : null}
          {doc.rentalDiscount ? <Row label="Giảm thuê dài ngày">{doc.rentalDiscount.percent}%, bớt {money(doc.rentalDiscount.amount)}</Row> : null}
          <Row label={doc.rentalDiscount ? "Tiền thuê xe sau giảm" : "Tiền thuê xe"}>{money(doc.rentalTotal)}</Row>
          {Number(doc.oneWayFee) > 0 ? <Row label="Phí trả khác chi nhánh">{money(doc.oneWayFee)}</Row> : null}
          <Row label="Tổng tiền">{money(doc.total)}</Row>
          {deposit > 0 ? <Row label="Tiền cọc giữ chỗ">{money(deposit)}</Row> : null}
          {doc.remainingRent != null ? <Row label={deposit > 0 ? "Còn lại sau cọc" : "Thanh toán tại chi nhánh"}>{money(doc.remainingRent)}</Row> : null}
          {extension > 0 ? <Row label="Tiền gia hạn đã ghi nhận">{money(extension)}</Row> : null}
        </dl>
      </Section>

      {children}

      <Section title="Điều khoản">
        <ol className="space-y-4 text-sm text-slate-700">
          {doc.articles.map((article) => (
            <li key={article.number} id={articleId(article.number)} tabIndex={-1} className="contract-article" data-testid={`contract-article-${article.number}`}>
              <p className="font-semibold text-slate-900">Điều {article.number}. {article.title}</p>
              <ol className="mt-1 space-y-1">
                {(article.clauses || []).map((clause, index) => (
                  <li key={index}>
                    {article.number}.{index + 1}. {clause}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      </Section>

      {licenseCopy ? <Section title="Bản sao GPLX kèm hợp đồng">{licenseCopy}</Section> : null}

      {doc.termsNote ? (
        <p className="mt-6 rounded-md bg-slate-50 p-3 text-xs text-slate-500" data-testid="contract-note">
          Ghi chú: {doc.termsNote}
        </p>
      ) : null}
    </div>
  );
}
