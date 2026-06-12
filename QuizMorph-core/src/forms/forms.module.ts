import { Module } from '@nestjs/common';
import { FormsService } from './forms.service';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [AuthModule, UsersModule],
  providers: [FormsService],
  exports: [FormsService],
})
export class FormsModule {}
