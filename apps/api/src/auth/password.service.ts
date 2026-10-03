import { Injectable, OnModuleInit } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

@Injectable()
export class PasswordService implements OnModuleInit {
  private dummyHash = '';

  async onModuleInit(): Promise<void> {
    // Verifying against a real hash when the user doesn't exist keeps response
    // times the same, so login timing doesn't reveal which emails are registered.
    this.dummyHash = await hash('not-a-real-password');
  }

  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string | undefined, password: string): Promise<boolean> {
    try {
      const matches = await verify(passwordHash ?? this.dummyHash, password);
      return passwordHash !== undefined && matches;
    } catch {
      return false;
    }
  }
}
