import { ViewTransition } from "react";
import { useLocation } from "react-router-dom";

/** The old page fades out and the new one in. Only the address path counts: a filter or a tab changes nothing here. */
export default function PageTransition({ children }) {
  const { pathname } = useLocation();
  return <LayoutTransition key={pathname}>{children}</LayoutTransition>;
}

/** The same for a whole layout, when a link leads from the public pages to the customer's own. */
export function LayoutTransition({ children }) {
  return <ViewTransition default="none" enter="page-in" exit="page-out">{children}</ViewTransition>;
}

/** A car photo that travels between its card and its own page. One photo per car on a page. */
export function CarPhoto({ vehicleId, children }) {
  return <ViewTransition name={`car-${vehicleId}`} default="none" share="car-photo">{children}</ViewTransition>;
}
