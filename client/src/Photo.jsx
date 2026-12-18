import React from "react";
import toast from "react-hot-toast";
export function Photo({ value, onChange, label, required=false }) {
  return (
    <label>
      {label}
      <input
        type="file"
        required={required && !value}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files[0];
          if (!file) return;
          if (file.size > 400000 || !["image/png","image/jpeg","image/webp"].includes(file.type)) {
            e.target.value=""; return toast.error("Choose a PNG, JPEG or WebP image under 400 KB");
          }
          const reader = new FileReader();
          reader.onerror = () => toast.error("Image could not be read. Choose it again.");
          reader.onload = () => onChange(reader.result);
          reader.readAsDataURL(file);
        }}
      />
      {value && <img alt={label} width="72" src={value} />}
    </label>
  );
}
