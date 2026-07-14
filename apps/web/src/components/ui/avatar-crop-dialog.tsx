"use client";

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactCrop, {
  type Crop,
  centerCrop,
  makeAspectCrop,
  type PixelCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/cn";

type AvatarCropDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageFile: File | null;
  onCropComplete: (croppedFile: File) => void;
};

const ASPECT = 1;
const CIRCLE = true;
const OUTPUT_SIZE = 256;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const DEFAULT_ZOOM = 1;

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
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [isCropping, setIsCropping] = useState(false);
  const [sliderValue, setSliderValue] = useState([DEFAULT_ZOOM]);
  const imgRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync slider value with zoom state
  useEffect(() => {
    setSliderValue([zoom]);
  }, [zoom]);

  const objectUrl = useMemo(
    () => (imageFile ? URL.createObjectURL(imageFile) : null),
    [imageFile],
  );

  const onImageLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
      const initialCrop = centerAspectCrop(width, height, ASPECT);
      setCrop(initialCrop);
    },
    [],
  );

  const resetCrop = useCallback(() => {
    if (imgRef.current) {
      const { naturalWidth: width, naturalHeight: height } = imgRef.current;
      setCrop(centerAspectCrop(width, height, ASPECT));
      setZoom(DEFAULT_ZOOM);
    }
  }, []);

  const handleSliderChange = useCallback((value: number[]) => {
    setSliderValue(value);
    setZoom(value[0]);
  }, []);

  const zoomIn = useCallback(() => {
    setZoom((prev) => Math.min(prev + 0.25, MAX_ZOOM));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((prev) => Math.max(prev - 0.25, MIN_ZOOM));
  }, []);

  const handleCrop = useCallback(async () => {
    if (!imgRef.current || !crop || !imageFile) return;

    setIsCropping(true);

    try {
      const croppedBlob = await getCroppedImg(
        imgRef.current,
        crop,
        imageFile.type,
        OUTPUT_SIZE,
      );

      if (croppedBlob) {
        const croppedFile = new File([croppedBlob], imageFile.name, {
          type: imageFile.type,
        });
        onCropComplete(croppedFile);
        onOpenChange(false);
        setZoom(DEFAULT_ZOOM);
      }
    } finally {
      setIsCropping(false);
    }
  }, [crop, imageFile, onCropComplete, onOpenChange]);

  const handleCancel = useCallback(() => {
    setCrop(undefined);
    setZoom(DEFAULT_ZOOM);
    onOpenChange(false);
  }, [onOpenChange]);

  const previewUrl = useMemo(() => {
    if (!imgRef.current || !crop || !objectUrl) return null;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const cropX = (crop.x / 100) * imgRef.current.naturalWidth;
    const cropY = (crop.y / 100) * imgRef.current.naturalHeight;
    const cropWidth = (crop.width / 100) * imgRef.current.naturalWidth;
    const cropHeight = (crop.height / 100) * imgRef.current.naturalHeight;

    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.beginPath();
    ctx.arc(OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    ctx.drawImage(
      imgRef.current,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      0,
      0,
      OUTPUT_SIZE,
      OUTPUT_SIZE,
    );

    return canvas.toDataURL(imageFile?.type || "image/jpeg", 1);
  }, [crop, objectUrl, imageFile]);

  return (
    <Dialog open={open} onOpenChange={handleCancel}>
      <DialogContent className="max-w-xl p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle>Adjust Profile Photo</DialogTitle>
        </DialogHeader>

        <div className="px-6 pb-4 space-y-4 max-h-[60vh] overflow-y-auto">
          {/* Image crop area */}
          <div
            ref={containerRef}
            className="relative flex items-center justify-center bg-muted/50 rounded-xl overflow-hidden"
            style={{ minHeight: "300px" }}
          >
            {objectUrl && (
              <div
                className="relative transition-transform duration-200 ease-out"
                style={{ transform: `scale(${zoom})` }}
              >
                <ReactCrop
                  crop={crop}
                  onChange={(_, percentCrop) => setCrop(percentCrop)}
                  aspect={ASPECT}
                  circularCrop={CIRCLE}
                  keepSelection
                  className="react-crop-enhanced"
                >
                  <img
                    ref={imgRef}
                    alt="Avatar to crop"
                    className="max-h-80 w-auto select-none"
                    src={objectUrl}
                    onLoad={onImageLoad}
                    draggable={false}
                  />
                </ReactCrop>
              </div>
            )}
          </div>

          {/* Zoom controls */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                onClick={zoomOut}
                disabled={zoom <= MIN_ZOOM}
                className="shrink-0"
              >
                <ZoomOut className="size-3.5" />
              </Button>

              <Slider
                className="flex-1"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.05}
                value={sliderValue}
                onValueChange={handleSliderChange}
              />

              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                onClick={zoomIn}
                disabled={zoom >= MAX_ZOOM}
                className="shrink-0"
              >
                <ZoomIn className="size-3.5" />
              </Button>

              <div className="w-px h-6 bg-border mx-1" />

              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                onClick={resetCrop}
                className="shrink-0"
                title="Reset"
              >
                <RotateCcw className="size-3.5" />
              </Button>
            </div>

            <div className="flex items-center justify-center">
              <span className="text-xs text-muted-foreground">
                Drag to reposition • Scroll to zoom
              </span>
            </div>
          </div>

          {/* Live preview */}
          {previewUrl && (
            <div className="flex items-center justify-center gap-4 py-3 border-t border-border/50">
              <span className="text-xs text-muted-foreground">Preview:</span>
              <div className="relative">
                <div
                  className={cn(
                    "size-14 rounded-full overflow-hidden ring-2 ring-offset-2 ring-offset-background transition-all duration-200",
                    isCropping ? "ring-primary/50 scale-95" : "ring-border",
                  )}
                >
                  <img
                    alt="Preview"
                    className="size-full object-cover"
                    src={previewUrl}
                  />
                </div>
                {isCropping && (
                  <div className="absolute inset-0 flex items-center justify-center bg-background/60 rounded-full">
                    <div className="size-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                  </div>
                )}
              </div>
              <span className="text-xs text-muted-foreground font-mono">
                {OUTPUT_SIZE}x{OUTPUT_SIZE}
              </span>
            </div>
          )}
        </div>

        <DialogFooter variant="bare" className="px-6 pb-6 pt-4 border-t">
          <Button variant="outline" onClick={handleCancel}>
            Cancel
          </Button>
          <Button
            onClick={handleCrop}
            disabled={!crop || isCropping}
            loading={isCropping}
          >
            Apply Changes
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
  outputSize: number,
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const pixelCrop: PixelCrop = {
    unit: "px",
    x: (crop.x / 100) * image.naturalWidth,
    y: (crop.y / 100) * image.naturalHeight,
    width: (crop.width / 100) * image.naturalWidth,
    height: (crop.height / 100) * image.naturalHeight,
  };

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
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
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
