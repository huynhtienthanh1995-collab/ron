import { HashRouter, Route, Routes } from "react-router-dom";
import Welcome from "./pages/Welcome";
import Gallery from "./pages/Gallery";
import Booth from "./pages/Booth";
import Admin from "./pages/Admin";
import { LicenseGate } from "./components/License";

export default function App(): React.JSX.Element {
  return (
    <LicenseGate>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Welcome />} />
          <Route path="/booth" element={<Booth />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/admin/*" element={<Admin />} />
        </Routes>
      </HashRouter>
    </LicenseGate>
  );
}
