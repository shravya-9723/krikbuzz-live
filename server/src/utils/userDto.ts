import type { IUser, UserRole } from '../models/User';

export interface PublicUserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export function toPublicUser(user: IUser): PublicUserDTO {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
