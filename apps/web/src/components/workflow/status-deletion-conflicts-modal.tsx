import { AlertTriangle } from "lucide-react";
import { useState } from "react";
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

export interface DeletionConflictItem {
  id: string;
  name: string;
  count: number;
}

interface StatusDeletionConflictsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: DeletionConflictItem[];
  availableStatuses: Array<{ id?: string; name: string; category: string }>;
  onResolve: (
    mappings: Array<{ fromStatusId: string; toStatusId: string }>,
  ) => Promise<void>;
}

export function StatusDeletionConflictsModal({
  open,
  onOpenChange,
  conflicts,
  availableStatuses,
  onResolve,
}: StatusDeletionConflictsModalProps) {
  const [selectedMappings, setSelectedMappings] = useState<
    Record<string, string>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSelect = (fromId: string, toId: string) => {
    setSelectedMappings((prev) => ({
      ...prev,
      [fromId]: toId,
    }));
  };

  const allSelected = conflicts.every((c) => !!selectedMappings[c.id]);

  const handleSubmit = async () => {
    if (!allSelected) return;

    const mappings = conflicts.map((c) => ({
      fromStatusId: c.id,
      toStatusId: selectedMappings[c.id],
    }));

    setIsSubmitting(true);
    try {
      await onResolve(mappings);
      onOpenChange(false);
    } catch {
      // Errors are handled by caller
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
            <DialogTitle>Resolve Status Deletion Conflicts</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Some of the statuses you are deleting currently have active tasks.
            Please choose a target status for these tasks before proceeding.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2">
          <div className="rounded-md border overflow-y-auto max-h-[320px]">
            <Table>
              <TableHeader className="sticky top-0 bg-muted z-10 shadow-xs">
                <TableRow className="bg-transparent text-xs hover:bg-transparent border-b-0">
                  <TableHead className="w-40">Status Being Deleted</TableHead>
                  <TableHead className="w-24 text-center">
                    Active Tasks
                  </TableHead>
                  <TableHead>Target Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {conflicts.map((c) => {
                  const currentValue = selectedMappings[c.id] || "";
                  const filteredAvailableStatuses = availableStatuses.filter(
                    (st) =>
                      st.id && !conflicts.some((conf) => conf.id === st.id),
                  );

                  return (
                    <TableRow key={c.id} className="text-xs">
                      <TableCell className="font-semibold text-amber-600 dark:text-amber-400">
                        {c.name}
                      </TableCell>
                      <TableCell className="text-center font-medium">
                        {c.count}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={currentValue}
                          onValueChange={(val) => handleSelect(c.id, val)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Select target status...">
                              {
                                filteredAvailableStatuses.find(
                                  (st) => st.id === currentValue,
                                )?.name
                              }
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent side="bottom" align="start">
                            {filteredAvailableStatuses.map((st) => (
                              <SelectItem key={st.id} value={st.id ?? ""}>
                                {st.name}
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
            {isSubmitting ? "Saving..." : "Confirm & Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
