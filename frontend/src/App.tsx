import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DeployForm } from "./components/DeployForm";
import { DeploymentList } from "./components/DeploymentList";
import { StatsBar } from "./components/StatsBar";
import { ToastContainer } from "./components/Toast";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 1000 },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastContainer />
      <div className="app">
        <header className="header">
          <div className="header-inner">
            <span className="logo">▲ brimble</span>
            <span className="tagline">deployment pipeline</span>
          </div>
        </header>

        <main className="main">
          <StatsBar />
          <DeployForm />
          <section className="deployments-section">
            <h2>Deployments</h2>
            <DeploymentList />
          </section>
        </main>
      </div>
    </QueryClientProvider>
  );
}

export default App;
