"use client";

import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar";

import { cn } from "@/lib/cn";

const DEFAULT_AVATAR_SRC = "/default-avatar.svg";

function Avatar({ className, ...props }: AvatarPrimitive.Root.Props) {
  return (
    <AvatarPrimitive.Root
      className={cn(
        "inline-flex size-8 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-background align-middle font-medium text-xs",
        className,
      )}
      data-slot="avatar"
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: AvatarPrimitive.Image.Props) {
  return (
    <AvatarPrimitive.Image
      className={cn("size-full object-cover", className)}
      data-slot="avatar-image"
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  useDefaultImage = false,
  children,
  ...props
}: AvatarPrimitive.Fallback.Props & { useDefaultImage?: boolean }) {
  if (useDefaultImage) {
    return (
      <AvatarPrimitive.Fallback
        className={cn(
          "flex size-full items-center justify-center rounded-full bg-muted",
          className,
        )}
        data-slot="avatar-fallback"
        {...props}
      >
        <img
          alt="Default avatar"
          className="size-full object-cover"
          src={DEFAULT_AVATAR_SRC}
        />
      </AvatarPrimitive.Fallback>
    );
  }

  return (
    <AvatarPrimitive.Fallback
      className={cn(
        "flex size-full items-center justify-center rounded-full bg-muted",
        className,
      )}
      data-slot="avatar-fallback"
      {...props}
    >
      {children}
    </AvatarPrimitive.Fallback>
  );
}

export { Avatar, AvatarFallback, AvatarImage };
