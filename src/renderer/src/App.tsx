import { HashRouter, Route, Routes } from "react-router-dom";
import Welcome from "./pages/Welcome";
import Gallery from "./pages/Gallery";
import Booth from "./pages/Booth";
import PrintDesk from "./pages/PrintDesk";
import Admin from "./pages/Admin";
import { LicenseGate } from "./components/License";
import { RemoteBridge } from "./components/Remote";
import { KioskBridge } from "./components/Kiosk";

export default function App(): React.JSX.Element {
  return (
    <>
    <RemoteBridge />
    <LicenseGate>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Welcome />} />
          <Route path="/booth" element={<Booth />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/print" element={<PrintDesk />} />
          <Route path="/admin/*" element={<Admin />} />
        </Routes>
      </HashRouter>
    </LicenseGate>
    <KioskBridge />
    </>
  );
}
