import { Controller, Post, Body } from '@nestjs/common';
import { TechSearcherService } from './tech-researcher.service.js';

@Controller('langgraph/tech-researcher')
export class TechSearcherController {
    constructor(private readonly techSearcherService: TechSearcherService) {}
    @Post('start')
    start(@Body() body: { query: string, threadId: string }) {
        return this.techSearcherService.startResearch(body.query, body.threadId );
    }
    @Post('approve')
    approve(@Body() body: { threadId: string }) {
        return this.techSearcherService.approve(body.threadId);
    }
    @Post('reject')
    reject(@Body() body: { threadId: string }) {
        return this.techSearcherService.reject(body.threadId);
    }
    @Post('revision')
    revision(@Body() body: { threadId: string, feedback: string }) {
        return this.techSearcherService.revision(body.threadId, body.feedback);
    }
    @Post('getStatus')
    getState(@Body() body: { threadId: string }) {
        return this.techSearcherService.getState(body.threadId);
    }
}

