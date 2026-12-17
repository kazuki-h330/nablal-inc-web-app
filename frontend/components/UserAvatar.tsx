import type { User } from "@/lib/types";

type UserAvatarProps = {
  user: Pick<User, "name" | "role" | "avatar"> | null;
  /** Diameter in px; the default (34px) comes from .topbar-avatar. */
  size?: number;
  /** Colour the initial by role (admin / manager / staff) instead of the brand green. */
  roleColor?: boolean;
};

/** The user's profile picture, or the first letter of their name when none is set. */
export default function UserAvatar({ user, size, roleColor }: UserAvatarProps) {
  const className = `topbar-avatar${roleColor && user ? ` topbar-avatar-${user.role}` : ""}`;
  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.42) } : undefined;

  if (user?.avatar) {
    return (
      <span className={`${className} topbar-avatar-image`} style={style}>
        <img src={user.avatar} alt="" />
      </span>
    );
  }
  return (
    <span className={className} style={style} aria-hidden="true">
      {user?.name?.charAt(0) ?? "?"}
    </span>
  );
}
