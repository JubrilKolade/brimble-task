import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DeployForm } from "./components/DeployForm.tsx";
import { DeploymentList } from "./components/DeploymentList.tsx";
import { StatsBar } from "./components/StatsBar.tsx";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 1000 },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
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
