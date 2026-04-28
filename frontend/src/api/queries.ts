import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export const keys = {
  deployments: ["deployments"] as const,
  deployment: (id: string) => ["deployments", id] as const,
  logs: (id: string) => ["logs", id] as const,
};

export function useDeployments() {
  return useQuery({
    queryKey: keys.deployments,
    queryFn: api.getDeployments,
    refetchInterval: 3000, // poll for status updates
  });
}

export function useDeployment(id: string) {
  return useQuery({
    queryKey: keys.deployment(id),
    queryFn: () => api.getDeployment(id),
    refetchInterval: 2000,
  });
}

export function useCreateDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ gitUrl, name }: { gitUrl: string; name?: string }) =>
      api.createDeployment(gitUrl, name),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deployments }),
  });
}

export function useUploadDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, name }: { file: File; name?: string }) =>
      api.uploadDeployment(file, name),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deployments }),
  });
}

export function useDeleteDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteDeployment(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deployments }),
  });
}

export function useRedeployDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.redeployDeployment(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deployments }),
  });
}

export function useRollbackDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, imageTag }: { id: string; imageTag: string }) =>
      api.rollbackDeployment(id, imageTag),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deployments }),
  });
}

export function useImageHistory(id: string) {
  return useQuery({
    queryKey: ["history", id],
    queryFn: () => api.getImageHistory(id),
  });
}
