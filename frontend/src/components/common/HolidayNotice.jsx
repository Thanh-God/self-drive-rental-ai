import { Notice } from "./PageKit";
import { useApiData } from "../../hooks/useApiData";

/** PRICE-2: Admin is told in time when the holidays of a coming year are not in the system yet. */
export default function HolidayNotice() {
  const { data } = useApiData("/vehicles/holidays");
  if (!data?.missingYears?.length) return null;
  return <Notice error>Chưa có lịch nghỉ lễ năm {data.missingYears.join(", ")}. Đơn thuê trong năm đó không được cộng mức ngày lễ. Cần bổ sung lịch theo thông báo chính thức.</Notice>;
}
