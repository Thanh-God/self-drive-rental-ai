import { Outlet } from "react-router-dom";
import Footer from "../components/common/Footer";
import Navbar from "../components/common/Navbar";
import PageTransition, { LayoutTransition } from "../components/common/PageTransition";

export default function UserLayout() {
  return (
    <LayoutTransition><div className="urban-shell flex min-h-screen flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1">
        <PageTransition><Outlet /></PageTransition>
      </main>
      <Footer />
    </div></LayoutTransition>
  );
}
