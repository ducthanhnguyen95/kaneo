"use client";

import type React from "react";
import { useCallback, useRef, useState } from "react";
import ReactCrop, {
  type Crop,
  centerCrop,
  makeAspectCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/cn";

type AvatarCropDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageFile: File | null;
  onCropComplete: (croppedFile: File) => void;
};

const ASPECT = 1;
const CIRCLE = true;

function centerAspectCrop(
  mediaWidth: number,
  mediaHeight: number,
  aspect: number,
) {
  return centerCrop(
    makeAspectCrop(
      {
        unit: "%",
        width: 90,
      },
      aspect,
      mediaWidth,
      mediaHeight,
    ),
    mediaWidth,
    mediaHeight,
  );
}

export function AvatarCropDialog({
  open,
  onOpenChange,
  imageFile,
  onCropComplete,
}: AvatarCropDialogProps) {
  const [crop, setCrop] = useState<Crop>();
  const imgRef = useRef<HTMLImageElement>(null);

  const onImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
      const initialCrop = centerAspectCrop(width, height, ASPECT);
      setCrop(initialCrop);
    },
    [],
  );

  const handleCrop = useCallback(async () => {
    if (!imgRef.current || !crop || !imageFile) return;

    const croppedBlob = await getCroppedImg(
      imgRef.current,
      crop,
      imageFile.type,
    );
    if (croppedBlob) {
      const croppedFile = new File([croppedBlob], imageFile.name, {
        type: imageFile.type,
      });
      onCropComplete(croppedFile);
      onOpenChange(false);
    }
  }, [crop, imageFile, onCropComplete, onOpenChange]);

  const handleCancel = useCallback(() => {
    setCrop(undefined);
    onOpenChange(false);
  }, [onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={handleCancel}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Crop Profile Picture</DialogTitle>
        </DialogHeader>

        <div className="flex justify-center py-4">
          <div className={cn("overflow-hidden", CIRCLE && "rounded-full")}>
            <ReactCrop
              crop={crop}
              onChange={(_, percentCrop) => setCrop(percentCrop)}
              aspect={ASPECT}
              circularCrop={CIRCLE}
              keepSelection
            >
              {imageFile && (
                <img
                  ref={imgRef}
                  alt="Avatar to crop"
                  className="max-h-80 w-auto"
                  src={URL.createObjectURL(imageFile)}
                  onLoad={onImageLoad}
                />
              )}
            </ReactCrop>
          </div>
        </div>

        <DialogFooter variant="bare">
          <Button variant="outline" onClick={handleCancel}>
            Cancel
          </Button>
          <Button onClick={handleCrop} disabled={!crop}>
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function getCroppedImg(
  image: HTMLImageElement,
  crop: Crop,
  fileType: string,
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const cropX = (crop.x / 100) * image.naturalWidth;
  const cropY = (crop.y / 100) * image.naturalHeight;
  const cropWidth = (crop.width / 100) * image.naturalWidth;
  const cropHeight = (crop.height / 100) * image.naturalHeight;

  const outputSize = 256;
  canvas.width = outputSize;
  canvas.height = outputSize;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.beginPath();
  ctx.arc(outputSize / 2, outputSize / 2, outputSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  ctx.drawImage(
    image,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    0,
    0,
    outputSize,
    outputSize,
  );

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        resolve(blob);
      },
      fileType,
      1,
    );
  });
}
