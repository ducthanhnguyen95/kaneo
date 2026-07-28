import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ConflictItem } from "@/fetchers/workflow-status/check-project-conflicts";
import { toast } from "@/lib/toast";

interface ResolveConflictsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: ConflictItem[];
  onResolve: (
    mappings: Array<{ type: string; fromStatus: string; toStatus: string }>,
  ) => Promise<void>;
}

export function ResolveConflictsModal({
  open,
  onOpenChange,
  conflicts,
  onResolve,
}: ResolveConflictsModalProps) {
  // Mapping state: key = `${type}:::${currentStatus}`, value = targetStatus
  const [selectedMappings, setSelectedMappings] = useState<
    Record<string, string>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSelect = (key: string, value: string) => {
    setSelectedMappings((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const allSelected = conflicts.every((c) => {
    const key = `${c.type}:::${c.currentStatus}`;
    return !!selectedMappings[key];
  });

  const handleSubmit = async () => {
    if (!allSelected) {
      toast.error("Incomplete Mapping", {
        description: "Please select a target status for all conflicting items.",
      });
      return;
    }

    const mappings = conflicts.map((c) => {
      const key = `${c.type}:::${c.currentStatus}`;
      return {
        type: c.type,
        fromStatus: c.currentStatus,
        toStatus: selectedMappings[key],
      };
    });

    setIsSubmitting(true);
    try {
      await onResolve(mappings);
      toast.success("Conflicts Resolved", {
        description:
          "Task statuses migrated and Workspace Scheme enabled successfully.",
      });
      onOpenChange(false);
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      toast.error("Error resolving conflicts", {
        description: errorObj?.message || "Failed to resolve status conflicts.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2 text-warning">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            <DialogTitle>Resolve Status Conflicts</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Some tasks in this project use custom statuses that do not exist in
            the Workspace Scheme. Select a target status for each item before
            enabling the Workspace Scheme.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2">
          <div className="rounded-md border overflow-y-auto max-h-[320px]">
            <Table>
              <TableHeader className="sticky top-0 bg-muted z-10 shadow-xs">
                <TableRow className="bg-transparent text-xs hover:bg-transparent border-b-0">
                  <TableHead className="w-32">Issue Type</TableHead>
                  <TableHead className="w-40">Current Status</TableHead>
                  <TableHead className="w-24 text-center">Tasks</TableHead>
                  <TableHead>Target Status (Scheme)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conflicts.map((c) => {
                  const key = `${c.type}:::${c.currentStatus}`;
                  const currentValue = selectedMappings[key] || "";

                  return (
                    <TableRow key={key} className="text-xs">
                      <TableCell className="font-medium capitalize">
                        <Badge variant="outline" className="text-[10px]">
                          {c.type}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-semibold text-amber-600 dark:text-amber-400">
                        {c.currentStatus}
                      </TableCell>
                      <TableCell className="text-center font-medium">
                        {c.count}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={currentValue}
                          onValueChange={(val) => handleSelect(key, val)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select target status..." />
                          </SelectTrigger>
                          <SelectContent side="bottom" align="start">
                            {c.availableTargetStatuses.map((st) => (
                              <SelectItem key={st.name} value={st.name}>
                                {st.name} ({st.category})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!allSelected || isSubmitting}
            onClick={handleSubmit}
          >
            {isSubmitting ? "Applying..." : "Apply & Enable"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
