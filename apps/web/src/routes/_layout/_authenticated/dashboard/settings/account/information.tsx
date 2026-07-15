import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import PageTitle from "@/components/page-title";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AvatarCropDialog } from "@/components/ui/avatar-crop-dialog";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  AVATAR_ACCEPT_ATTRIBUTE,
  deleteAvatar,
  uploadAvatar,
  validateAvatarFile,
} from "@/fetchers/avatar/avatar";
import useUpdateUserProfile from "@/hooks/mutations/use-update-user-profile";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/account/information",
)({
  component: RouteComponent,
});

type ProfileFormValues = {
  name: string;
  email: string;
};

type NormalizedProfileValues = {
  name: string;
  email: string;
};

type AvatarAction = "remove" | "upload" | null;

const avatarQueryKeys = [
  ["session"],
  ["workspace", "full"],
  ["workspace-user", "active"],
  ["workspace-users"],
  ["active-workspace-users"],
  ["team-members"],
  ["tasks"],
  ["task"],
  ["task-children"],
  ["my-tasks"],
  ["task-relations"],
  ["activities"],
  ["comments"],
  ["public-project"],
] as const;

function normalizeProfileValues(
  data: ProfileFormValues,
): NormalizedProfileValues {
  return {
    name: data.name.trim(),
    email: data.email,
  };
}

function AvatarWithOverlay({
  src,
  alt,
  onClick,
  disabled,
  isDragging,
}: {
  src?: string;
  alt?: string;
  onClick?: () => void;
  disabled?: boolean;
  isDragging?: boolean;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [imageError, setImageError] = useState(false);

  const hasValidImage = src && !imageError;
  const isClickable = Boolean(onClick) && !disabled;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: UI styling handles mouse events
    <div
      className={cn(
        "relative inline-block shrink-0",
        isClickable && "cursor-pointer",
      )}
      onMouseEnter={() => isClickable && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: UI handles click event */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: UI handles click event */}
      <div
        className={cn(
          "relative rounded-full transition-all duration-200",
          isDragging &&
            "ring-4 ring-primary/30 ring-offset-4 ring-offset-background scale-105",
        )}
        onClick={isClickable ? onClick : undefined}
      >
        <Avatar className="size-14">
          {hasValidImage ? (
            <AvatarImage
              src={src}
              alt={alt || ""}
              onError={() => setImageError(true)}
            />
          ) : (
            <AvatarFallback
              className="border border-border/30 text-sm font-medium"
              useDefaultImage
            />
          )}
        </Avatar>

        {/* Hover overlay */}
        {isClickable && !disabled && (
          <div
            className={cn(
              "absolute inset-0 flex items-center justify-center rounded-full bg-black/40 backdrop-blur-[2px] transition-all duration-200 ease-out",
              isHovered
                ? "opacity-100 scale-100"
                : "opacity-0 scale-95 pointer-events-none",
            )}
          >
            <svg
              className="size-6 text-white"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <title>Camera</title>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z"
              />
            </svg>
          </div>
        )}

        {/* Loading ring */}
        {disabled && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/20">
            <div className="size-7 rounded-full border-2 border-white/30 border-t-white animate-spin" />
          </div>
        )}
      </div>

      {/* Drag-drop indicator */}
      {isDragging && (
        <div className="absolute inset-0 flex items-center justify-center rounded-full bg-primary/20 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-1">
            <svg
              className="size-6 text-primary animate-bounce"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <title>Upload</title>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
              />
            </svg>
            <span className="text-xs font-medium text-primary">Drop</span>
          </div>
        </div>
      )}
    </div>
  );
}

function RouteComponent() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { mutateAsync: updateProfile } = useUpdateUserProfile();
  const [avatarAction, setAvatarAction] = useState<AvatarAction>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarImageOverride, setAvatarImageOverride] = useState<
    string | null | undefined
  >(undefined);
  const [avatarCropOpen, setAvatarCropOpen] = useState(false);
  const [avatarFileToCrop, setAvatarFileToCrop] = useState<File | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Derived state - must be after all useState calls that it depends on
  const isAvatarUpdating = avatarAction !== null;
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const debounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isSavingRef = useRef(false);
  const queuedSaveRef = useRef<ProfileFormValues | null>(null);
  const lastSavedRef = useRef<NormalizedProfileValues | null>(null);
  const profileSchema = z.object({
    name: z
      .string()
      .min(1, t("settings:informationPage.validation.nameRequired"))
      .min(2, t("settings:informationPage.validation.nameShort")),
    email: z
      .string()
      .email(t("settings:informationPage.validation.invalidEmail")),
  });

  const profileForm = useForm<ProfileFormValues>({
    resolver: standardSchemaResolver(profileSchema),
    mode: "onChange",
    defaultValues: {
      name: user?.name || "",
      email: user?.email || "",
    },
  });

  useEffect(() => {
    if (!user) return;

    const nextValues = {
      name: user.name || "",
      email: user.email || "",
    };
    lastSavedRef.current = normalizeProfileValues(nextValues);

    if (!profileForm.formState.isDirty) {
      profileForm.reset(nextValues);
    }
  }, [user, profileForm]);

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl) {
        URL.revokeObjectURL(avatarPreviewUrl);
      }
    };
  }, [avatarPreviewUrl]);

  useEffect(() => {
    const currentImage = user?.image ?? null;
    if (
      avatarImageOverride !== undefined &&
      avatarImageOverride === currentImage
    ) {
      setAvatarImageOverride(undefined);
    }
  }, [avatarImageOverride, user?.image]);

  const invalidateAvatarQueries = useCallback(async () => {
    await Promise.all(
      avatarQueryKeys.map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  }, [queryClient]);

  const getAvatarValidationMessage = useCallback(
    (error: ReturnType<typeof validateAvatarFile>) => {
      switch (error) {
        case "empty":
          return t("settings:informationPage.avatarEmptyFileError");
        case "too-large":
          return t("settings:informationPage.avatarFileSizeError");
        case "unsupported-type":
          return t("settings:informationPage.avatarFileTypeError");
        default:
          return t("settings:informationPage.avatarUploadError");
      }
    },
    [t],
  );

  const openCropDialog = useCallback(
    (file: File) => {
      const validationError = validateAvatarFile(file);
      if (validationError) {
        toast.error(getAvatarValidationMessage(validationError));
        return;
      }

      setAvatarFileToCrop(file);
      setAvatarCropOpen(true);
    },
    [getAvatarValidationMessage],
  );

  const handleAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;
    openCropDialog(file);
  };

  const handleAvatarCropComplete = async (croppedFile: File) => {
    const previousImage =
      avatarImageOverride === undefined
        ? (user?.image ?? null)
        : avatarImageOverride;

    setAvatarPreviewUrl(URL.createObjectURL(croppedFile));
    setAvatarAction("upload");
    let uploadedImage: string | null = null;

    try {
      const image = await uploadAvatar(croppedFile);
      uploadedImage = image;
      await updateProfile({ image });
      setAvatarImageOverride(image);
      await invalidateAvatarQueries();
      if (previousImage && previousImage !== image) {
        await deleteAvatar(previousImage).catch(() => undefined);
      }
      toast.success(t("settings:informationPage.avatarUploadSuccess"));
    } catch (error) {
      if (uploadedImage) {
        await deleteAvatar(uploadedImage).catch(() => undefined);
      }
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:informationPage.avatarUploadError"),
      );
    } finally {
      setAvatarPreviewUrl(null);
      setAvatarAction(null);
    }
  };

  const handleAvatarRemove = async () => {
    const previousImage =
      avatarImageOverride === undefined
        ? (user?.image ?? null)
        : avatarImageOverride;
    setAvatarAction("remove");

    try {
      await updateProfile({ image: null });
      setAvatarImageOverride(null);
      await invalidateAvatarQueries();
      if (previousImage) {
        await deleteAvatar(previousImage).catch(() => undefined);
      }
      toast.success(t("settings:informationPage.avatarRemoveSuccess"));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("settings:informationPage.avatarRemoveError"),
      );
    } finally {
      setAvatarAction(null);
    }
  };

  // Drag and drop handlers
  const handleDragEnter = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isAvatarUpdating) {
        setIsDraggingOver(true);
      }
    },
    [isAvatarUpdating],
  );

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < 0 || x >= rect.width || y < 0 || y >= rect.height) {
      setIsDraggingOver(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingOver(false);

      if (isAvatarUpdating) return;

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        const file = files[0];
        const validationError = validateAvatarFile(file);
        if (validationError) {
          toast.error(getAvatarValidationMessage(validationError));
          return;
        }
        openCropDialog(file);
      }
    },
    [isAvatarUpdating, openCropDialog, getAvatarValidationMessage],
  );

  const saveProfile = useCallback(
    async (data: ProfileFormValues) => {
      const normalizedData = normalizeProfileValues(data);

      if (lastSavedRef.current?.name === normalizedData.name) {
        return;
      }

      if (isSavingRef.current) {
        queuedSaveRef.current = data;
        return;
      }

      isSavingRef.current = true;

      try {
        await updateProfile({
          name: normalizedData.name,
        });

        profileForm.reset(normalizedData, { keepDirty: false });
        lastSavedRef.current = normalizedData;
        queuedSaveRef.current = null;

        await queryClient.invalidateQueries({ queryKey: ["session"] });
        toast.success(t("settings:informationPage.updateSuccess"));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : t("settings:informationPage.updateError"),
        );
      } finally {
        isSavingRef.current = false;

        if (queuedSaveRef.current) {
          const queuedData = queuedSaveRef.current;
          queuedSaveRef.current = null;
          await saveProfile(queuedData);
        }
      }
    },
    [t, updateProfile, queryClient, profileForm],
  );

  const debouncedSave = useCallback(
    (data: ProfileFormValues) => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }

      debounceTimeoutRef.current = setTimeout(() => {
        saveProfile(data);
      }, 1000);
    },
    [saveProfile],
  );

  useEffect(() => {
    const subscription = profileForm.watch(() => {
      if (profileForm.formState.isDirty && profileForm.formState.isValid) {
        debouncedSave(profileForm.getValues());
      }
    });

    return () => subscription.unsubscribe();
  }, [profileForm, debouncedSave]);

  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  const image =
    avatarPreviewUrl ??
    (avatarImageOverride === undefined
      ? (user?.image ?? "")
      : (avatarImageOverride ?? ""));
  const hasAvatar = Boolean(
    avatarImageOverride === undefined ? user?.image : avatarImageOverride,
  );

  return (
    <>
      <PageTitle title={t("settings:informationPage.pageTitle")} />
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">
            {t("settings:informationPage.title")}
          </h1>
          <p className="text-muted-foreground">
            {t("settings:informationPage.subtitle")}
          </p>
        </div>

        <div className="space-y-6">
          <div className="space-y-1">
            <h2 className="text-md font-medium">
              {t("settings:informationPage.sectionTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("settings:informationPage.sectionSubtitle")}
            </p>
          </div>

          <div className="space-y-4 border border-border rounded-md p-4 bg-sidebar">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">
                  {t("settings:informationPage.profilePicture")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("settings:informationPage.profilePictureHint")}
                </p>
              </div>

              <div className="flex items-center gap-4">
                {/* Hidden file input */}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept={AVATAR_ACCEPT_ATTRIBUTE}
                  aria-label={t("settings:informationPage.changePicture")}
                  className="sr-only"
                  disabled={isAvatarUpdating}
                  onChange={handleAvatarFileChange}
                />

                {/* Avatar with overlay and drag-drop */}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: drag-drop handlers are standard on div */}
                <div
                  onDragEnter={handleDragEnter}
                  onDragLeave={handleDragLeave}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                >
                  <AvatarWithOverlay
                    src={image || undefined}
                    alt={user?.name || ""}
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={isAvatarUpdating}
                    isDragging={isDraggingOver}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasAvatar && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      loading={avatarAction === "remove"}
                      disabled={isAvatarUpdating}
                      onClick={handleAvatarRemove}
                    >
                      <Trash2 aria-hidden="true" />
                      {t("settings:informationPage.removePicture")}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <Separator />

            <Form {...profileForm}>
              <form className="space-y-4">
                <FormField
                  control={profileForm.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                          <FormLabel className="text-sm font-medium">
                            {t("settings:informationPage.fullName")}
                          </FormLabel>
                        </div>
                        <FormControl>
                          <Input
                            className="w-48"
                            placeholder={t(
                              "settings:informationPage.fullNamePlaceholder",
                            )}
                            {...field}
                          />
                        </FormControl>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <Separator />

                <FormField
                  control={profileForm.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                          <FormLabel className="text-sm font-medium">
                            {t("settings:informationPage.email")}
                          </FormLabel>
                        </div>
                        <FormControl>
                          <Input
                            className="w-48"
                            placeholder={t(
                              "settings:informationPage.emailPlaceholder",
                            )}
                            {...field}
                            disabled
                            value={user?.email || ""}
                          />
                        </FormControl>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </form>
            </Form>
          </div>
        </div>
      </div>

      <AvatarCropDialog
        open={avatarCropOpen}
        onOpenChange={setAvatarCropOpen}
        imageFile={avatarFileToCrop}
        onCropComplete={handleAvatarCropComplete}
      />
    </>
  );
}
