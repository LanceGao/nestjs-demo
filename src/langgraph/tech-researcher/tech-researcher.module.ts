import { Module } from '@nestjs/common';
import { TechSearcherService } from './tech-researcher.service.js';
import { TechSearcherController } from './tech-researcher.controller.js';

@Module({
    controllers: [TechSearcherController],
    providers: [TechSearcherService]
})

export class TechSearcherModule {}
