export type SprintStatus = "planned" | "active" | "completed";

type Sprint = {
  id: string;
  projectId: string;
  name: string;
  goal: string | null;
  duration: string;
  status: SprintStatus;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export default Sprint;
