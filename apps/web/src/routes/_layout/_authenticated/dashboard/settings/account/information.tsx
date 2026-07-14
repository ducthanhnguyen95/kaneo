import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Camera, Trash2 } from "lucide-react";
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

  const getAvatarValidationMessage = (
    error: ReturnType<typeof validateAvatarFile>,
  ) => {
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
  };

  const handleAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      toast.error(getAvatarValidationMessage(validationError));
      return;
    }

    setAvatarFileToCrop(file);
    setAvatarCropOpen(true);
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
  const isAvatarUpdating = avatarAction !== null;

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
              <div className="flex items-center gap-3">
                <Avatar className="size-14">
                  <AvatarImage src={image} alt={user?.name || ""} />
                  <AvatarFallback
                    className="border border-border/30 text-sm font-medium"
                    useDefaultImage
                  />
                </Avatar>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept={AVATAR_ACCEPT_ATTRIBUTE}
                    aria-label={t("settings:informationPage.changePicture")}
                    className="sr-only"
                    disabled={isAvatarUpdating}
                    onChange={handleAvatarFileChange}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={avatarAction === "upload"}
                    disabled={isAvatarUpdating}
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    <Camera aria-hidden="true" />
                    {t("settings:informationPage.changePicture")}
                  </Button>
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
