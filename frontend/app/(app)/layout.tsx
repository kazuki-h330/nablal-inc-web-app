import AuthGuard from "@/components/AuthGuard";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <div className="app-shell">
        <Sidebar />
        <div className="main-area">
          <TopBar />
          <main className="main">{children}</main>
        </div>
      </div>
    </AuthGuard>
  );
}
