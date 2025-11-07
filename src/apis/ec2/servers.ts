import express, { Request, Response } from "express";
import {
  EC2Client,
  DescribeInstancesCommand,
  DescribeInstanceAttributeCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  RunInstancesCommand,
  TerminateInstancesCommand,
  ModifyInstanceAttributeCommand,
} from "@aws-sdk/client-ec2";
import {
  DescribeInstanceInformationCommand,
  SendCommandCommand,
  SSMClient,
} from "@aws-sdk/client-ssm";

const router = express.Router();

const client = new EC2Client({
  region: process.env.AWS_REGION,
});

const ssm = new SSMClient({ region: process.env.AWS_REGION });

router.get("/:max", async (req: Request, res: Response) => {
  try {
    let nextToken = undefined;
    let page = 1;
    const pageSize: number = parseInt(req.params.max);
    let index = 0;
    do {
      console.log(`Fetching page ${page}...`);

      const command = new DescribeInstancesCommand({
        MaxResults: pageSize,
        NextToken: nextToken,
      });

      const response: any = await client.send(command);

      const reservations = response.Reservations || [];
      for (const reservation of reservations) {
        for (const instance of reservation.Instances || []) {
          console.log({
            slNo: index + 1,
            InstanceId: instance.InstanceId,
            KeyName: instance.KeyName,
            State: instance.State?.Name,
            Type: instance.InstanceType,
            PublicIp: instance.PublicIpAddress,
            LaunchTime: instance.LaunchTime,
          });
          index++;
        }
      }

      nextToken = response.NextToken;
      // console.log(`NextToken: ${nextToken}`);
      page++;
    } while (nextToken);
  } catch (err) {
    console.error("Error listing instances:", err);
  }
});

router.post("/", async (req: Request, res: Response) => {
  const { maxResults, nextToken } = req.body;

  try {
    const input = {
      MaxResults: maxResults,
      NextToken: nextToken,
    };

    const command = new DescribeInstancesCommand(input);
    const response = await client.send(command);

    const instances: any = [];
    response.Reservations?.forEach((reservation, index) => {
      //   console.log("reservation:", JSON.stringify(reservation, null, 2));

      reservation.Instances?.forEach((instance, instanceIndex) => {
        instances.push({
          slNo: index + 1,
          InstanceId: instance.InstanceId,
          KeyName: instance.KeyName,
          ImageId: instance.ImageId,
          State: instance.State?.Name,
          Type: instance.InstanceType,
          PublicIp: instance.PublicIpAddress,
          LaunchTime: instance.LaunchTime,
        });
      });
    });

    console.log("EC2 Instances:");
    console.table(instances);

    res.status(200).json({
      message: "List of EC2 instances",
      response: instances,
      nextToken: response.NextToken || null,
    });
  } catch (err) {
    console.error("Error listing instances:", err);
  }
});

router.get(
  "/instanceSpecificProperty/:instanceId",
  async (req: Request, res: Response) => {
    const instanceId = req.params.instanceId;

    try {
      const command = new DescribeInstanceAttributeCommand({
        InstanceId: instanceId,
        Attribute: "instanceType",
      });

      const response = await client.send(command);
      console.log("Instance Details:", response);

      res.status(200).json({
        message: `Details for instance ${instanceId}`,
        response,
      });
    } catch (err) {
      console.error(`Error fetching details for instance ${instanceId}:`, err);
      res.status(500).json({ error: "Failed to fetch instance details" });
    }
  }
);

router.get("/details/:instanceId", async (req: Request, res: Response) => {
  try {
    const instanceId = req.params.instanceId;
    const command = new DescribeInstancesCommand({
      InstanceIds: [instanceId],
    });

    const result = await client.send(command);

    const reservations: any =
      result.Reservations?.map((res) => res.Instances) || [];

    const response = reservations[0];

    console.log("Instance Details:", response);

    const instanceData = [];

    if (response.length > 0) {
      const instance = response[0];
      instanceData.push({
        InstanceId: instance.InstanceId,
        KeyName: instance.KeyName,
        ImageId: instance.ImageId,
        State: instance.State?.Name,
        Type: instance.InstanceType,
        PublicIp: instance.PublicIpAddress,
        LaunchTime: instance.LaunchTime,
        cpuOptions: instance.CpuOptions,
        SecurityGroups: instance.SecurityGroups,
        Tags: instance.Tags,
        VpcId: instance.VpcId,
      });

      res.status(200).json({
        message: `Details for instance ${instanceId}`,
        response: response,
      });
    } else {
      console.log("No instance found with ID:", instanceId);
    }
  } catch (err) {
    console.error("Error listing instances:", err);
    res.status(500).json({ error: "Failed to list instances" });
  }
});

router.get("/stopInstance/:instanceId", async (req: Request, res: Response) => {
  try {
    const input = {
      InstanceIds: [req.params.instanceId],
    };

    const command = new StopInstancesCommand(input);
    const response = await client.send(command);
    console.log("Instance stopped:", response);
    res.status(200).json({
      message: `Instance ${req.params.instanceId} stopped successfully`,
      response: response.StoppingInstances,
    });
  } catch (error: any) {
    console.error(`Error stopping instance ${req.params.instanceId}:`, error);
    res
      .status(500)
      .json({ error: "Failed to stop instance:", ErrorDetails: error });
  }
});

router.get(
  "/startInstance/:instanceId",
  async (req: Request, res: Response) => {
    try {
      const input = {
        InstanceIds: [req.params.instanceId],
      };

      const command = new StartInstancesCommand(input);
      const response = await client.send(command);
      console.log("Instance stopped:", response);
      res.status(200).json({
        message: `Instance ${req.params.instanceId} started successfully`,
        response: response.StartingInstances,
      });
    } catch (error: any) {
      console.error(`Error starting instance ${req.params.instanceId}:`, error);
      res
        .status(500)
        .json({ error: "Failed to start instance:", ErrorDetails: error });
    }
  }
);

router.post("/create", async (req: Request, res: Response) => {
  const {
    DeviceName,
    VolumeSize,
    ImageId,
    InstanceType,
    MinCount,
    MaxCount,
    KeyName,
    SecurityGroupIds,
    ResourceType,
    Key,
    Value,
  } = req.body;
  try {
    const input: any = {
      BlockDeviceMappings: [
        {
          DeviceName,
          Ebs: {
            VolumeSize,
          },
        },
      ],
      ImageId,
      InstanceType,
      MinCount,
      MaxCount,
      KeyName,
      SecurityGroupIds: [SecurityGroupIds],
      TagSpecifications: [
        {
          ResourceType,
          Tags: [{ Key, Value }],
        },
      ],
    };

    const command = new RunInstancesCommand(input);
    const response: any = await client.send(command);
    console.log("Instance started:", response);

    res.status(200).json({
      message: `Instance '${response.Instances[0].InstanceId}' started successfully`,
      response: response.Instances,
    });
  } catch (error: any) {
    console.error(`Error starting instance ${req.params.instanceId}:`, error);
    res
      .status(500)
      .json({ error: "Failed to start instance:", ErrorDetails: error });
  }
});

router.delete(
  "/terminate/:instanceId/:dryRun",
  async (req: Request, res: Response) => {
    try {
      const input = {
        InstanceIds: [req.params.instanceId],
        DryRun: req.params.dryRun === "true" ? true : false,
      };

      const command = new TerminateInstancesCommand(input);
      const response = await client.send(command);
      console.log("Instance terminated:", response);
      res.status(200).json({
        message: `Instance ${req.params.instanceId} terminated successfully`,
        response: response.TerminatingInstances,
      });
    } catch (error: any) {
      console.error(
        `Error terminating instance ${req.params.instanceId}:`,
        error
      );
      res
        .status(500)
        .json({ error: "Failed to terminate instance:", ErrorDetails: error });
    }
  }
);

router.put("/modify/:instanceId", async (req: Request, res: Response) => {
  try {
    const { gitRepoUrl, directory } = req.body;
    let userDataScript = `#!/bin/bash
       # Navigate to the directory
        cd /home/ubuntu/${directory}     
        
        # Create a file to indicate the directory is ready
        echo "Directory ${directory} is ready!" > /home/ubuntu/${directory}/ready.txt
        `;

    if (gitRepoUrl) {
      userDataScript += `git clone ${gitRepoUrl}`;
    }

    console.log("User Data Script:", userDataScript);

    const input: any = {
      InstanceId: req.params.instanceId,
      InstanceType: {
        Value: req.body.InstanceType,
      },
      UserData: Buffer.from(userDataScript).toString("base64"),
    };

    // console.log("Modifying instance with input:", input);

    const command = new ModifyInstanceAttributeCommand(input);
    const response = await client.send(command);
    console.log("Instance type updated:", response);
    res.status(200).json({
      message: `Instance for ${req.params.instanceId} modified successfully`,
      response: response,
    });
  } catch (error: any) {
    console.error(
      `Error updating instance type for ${req.params.instanceId}:`,
      error
    );
    res.status(500).json({
      error: "Failed to update instance type:",
      ErrorDetails: error,
    });
  }
});

router.post("/createWithScript", async (req: Request, res: Response) => {
  const {
    DeviceName,
    VolumeSize,
    ImageId,
    InstanceType,
    MinCount,
    MaxCount,
    KeyName,
    SecurityGroupIds,
    ResourceType,
    Key,
    Value,
    gitRepoUrl,
    directory,
    privateKey,
  } = req.body;

  let userDataScript = `#!/bin/bash
        sudo apt update -y
        curl -fsSL https://deb.nodesource.com/setup_current.x | sudo -E bash -
        sudo apt install -y nodejs

        # If you want to create a folder as the ubuntu user (even if you're currently root, like in EC2 UserData), With -p (safe and creates parents if needed), you can do:
        sudo -u ubuntu mkdir -p /home/ubuntu/${directory}

        # And to ensure 'ubuntu' owns it:
        sudo chown -R ubuntu:ubuntu /home/ubuntu/${directory}
        
        sudo -u ubuntu mkdir -p /home/ubuntu/.ssh
        sudo chown ubuntu:ubuntu /home/ubuntu/.ssh/id_rsa
        sudo chmod 700 /home/ubuntu/.ssh
        sudo chmod 600 /home/ubuntu/.ssh/id_rsa

        echo "-----BEGIN OPENSSH PRIVATE KEY-----" > /home/ubuntu/.ssh/id_rsa
        echo "${privateKey}" >> /home/ubuntu/.ssh/id_rsa
        echo "-----END OPENSSH PRIVATE KEY-----" >> /home/ubuntu/.ssh/id_rsa

        #echo "<YOUR_PRIVATE_KEY>" > /home/ubuntu/.ssh/id_rsa
        #sudo -u ubuntu ssh-keygen -t rsa -b 4096 -C "anup@itobuz.com" -f /home/ubuntu/.ssh/id_rsa -N ""

        sudo -u ubuntu ssh-keyscan github.com >> /home/ubuntu/.ssh/known_hosts
        cd /home/ubuntu/${directory}
        `;

  if (gitRepoUrl) {
    // # Clone repository into the ${directory} directory
    userDataScript += `sudo -u ubuntu  git clone ${gitRepoUrl}`;
  }

  console.log("User Data Script:", userDataScript);

  try {
    const input: any = {
      BlockDeviceMappings: [
        {
          DeviceName,
          Ebs: {
            VolumeSize,
          },
        },
      ],
      ImageId,
      InstanceType,
      MinCount,
      MaxCount,
      KeyName,
      SecurityGroupIds: [SecurityGroupIds],
      TagSpecifications: [
        {
          ResourceType,
          Tags: [{ Key, Value }],
        },
      ],
      // UserData: Buffer.from(
      //   `#!/bin/bash
      //   sudo apt update -y
      //   sudo apt install -y nodejs
      //   `
      // ).toString("base64"),
      UserData: Buffer.from(userDataScript).toString("base64"),
    };

    const command = new RunInstancesCommand(input);
    const response: any = await client.send(command);
    // console.log("Instance started:", response);

    res.status(200).json({
      message: `Instance '${response.Instances[0].InstanceId}' started successfully`,
      response: response.Instances,
    });
  } catch (error: any) {
    console.error(`Error starting instance ${req.params.instanceId}:`, error);
    res
      .status(500)
      .json({ error: "Failed to start instance:", ErrorDetails: error });
  }
});

router.post("/createWithScriptWithSSM", async (req: Request, res: Response) => {
  const {
    DeviceName,
    VolumeSize,
    ImageId,
    InstanceType,
    MinCount,
    MaxCount,
    KeyName,
    SecurityGroupIds,
    ResourceType,
    Key,
    Value,
    gitRepoUrl,
    directory,
  } = req.body;

  let userDataScript = `#!/bin/bash
        sudo apt update -y
        curl -fsSL https://deb.nodesource.com/setup_current.x | sudo -E bash -
        sudo apt install -y nodejs

        sudo snap install amazon-ssm-agent --classic
        sudo systemctl enable snap.amazon-ssm-agent.amazon-ssm-agent
        sudo systemctl start snap.amazon-ssm-agent.amazon-ssm-agent
        sudo systemctl status snap.amazon-ssm-agent.amazon-ssm-agent --no-pager
        `;

  try {
    const input: any = {
      BlockDeviceMappings: [
        {
          DeviceName,
          Ebs: {
            VolumeSize,
          },
        },
      ],
      ImageId,
      InstanceType,
      MinCount,
      MaxCount,
      KeyName,
      SecurityGroupIds: [SecurityGroupIds],
      TagSpecifications: [
        {
          ResourceType,
          Tags: [{ Key, Value }],
        },
      ],
      IamInstanceProfile: {
        // Arn: "arn:aws:iam::034014525464",
        Name: "AmazonEKSNodeRole",
      },
      UserData: Buffer.from(userDataScript).toString("base64"),
    };

    const command = new RunInstancesCommand(input);
    const response: any = await client.send(command);

    const instanceId = response.Instances[0].InstanceId;
    console.log(`EC2 instance launched: ${instanceId}`);

    // 3️⃣ Wait until instance is running
    let instanceState = "pending";
    while (instanceState !== "running") {
      console.log("Waiting for instance to start...");
      await new Promise((r) => setTimeout(r, 10000));

      const command2 = new DescribeInstancesCommand({
        InstanceIds: [instanceId],
      });
      const desc: any = await client.send(command2);
      instanceState = desc.Reservations[0].Instances[0].State.Name;
    }
    console.log("Instance is running.");

    // 2️⃣ Wait until running
    await waitForRunning(instanceId);

    // 3️⃣ Wait until SSM is Online
    await waitForSSMOnline(instanceId);

    console.log("Cloning GitHub repo via SSM...");

    const cloneCmd = new SendCommandCommand({
      InstanceIds: [instanceId],
      Targets: [{ Key: "InstanceIds", Values: [instanceId] }],
      DocumentName: "AWS-RunShellScript",
      Parameters: {
        commands: [
          `sudo -u ubuntumkdir -p /home/ubuntu/${directory}`,
          `cd /home/ubuntu/${directory}`,
          `if [ ! -d delivery_tracking_app ]; then git clone https://github.com/itobuztech/delivery_tracking_app.git; else cd delivery_tracking_app && git pull; fi`,
          `sudo chown -R ubuntu:ubuntu /home/ubuntu/${directory}`,
        ],
      },
    });

    await ssm.send(cloneCmd);
    console.log("Repo cloned successfully.");

    res.status(200).json({
      message: `Instance '${response.Instances[0].InstanceId}' started successfully`,
      response: response.Instances,
    });
  } catch (error: any) {
    console.error(`Error starting instance ${req.params.instanceId}:`, error);
    res
      .status(500)
      .json({ error: "Failed to start instance:", ErrorDetails: error });
  }
});

// Wait until EC2 instance is in "running" state
async function waitForRunning(instanceId: string) {
  let state: any = "pending";
  while (state !== "running") {
    console.log(`Waiting for instance ${instanceId} to be running...`);
    await new Promise((r) => setTimeout(r, 10000));
    const desc: any = await client.send(
      new DescribeInstancesCommand({ InstanceIds: [instanceId] })
    );
    state = desc.Reservations[0].Instances[0].State.Name;
  }
  console.log(`✅ Instance ${instanceId} is running.`);
}

// Wait until SSM shows instance as "Online"
async function waitForSSMOnline(instanceId: string) {
  let online = false;
  while (!online) {
    console.log(`Waiting for instance ${instanceId} to register with SSM...`);
    await new Promise((r) => setTimeout(r, 10000));
    const info: any = await ssm.send(
      new DescribeInstanceInformationCommand({})
    );
    const match = info.InstanceInformationList.find(
      (i: any) => i.InstanceId === instanceId
    );
    if (match && match.PingStatus === "Online") {
      online = true;
    }
  }
  console.log(`✅ Instance ${instanceId} is Online in SSM.`);
}

router.put("/ssm/:instanceId", async (req: Request, res: Response) => {
  const directory = req.body.directory;
  const instanceId = req.params.instanceId;
  try {
    // 2️⃣ Wait until running
    await waitForRunning(instanceId);

    // 3️⃣ Wait until SSM is Online
    await waitForSSMOnline(instanceId);

    console.log("Cloning GitHub repo via SSM...");

    const cloneCmd = new SendCommandCommand({
      InstanceIds: [instanceId],
      Targets: [{ Key: "InstanceIds", Values: [instanceId] }],
      DocumentName: "AWS-RunShellScript",
      Parameters: {
        commands: [
          `sudo -u ubuntumkdir -p /home/ubuntu/${directory}`,
          `cd /home/ubuntu/${directory}`,
          `if [ ! -d delivery_tracking_app ]; then git clone https://github.com/itobuztech/delivery_tracking_app.git; else cd delivery_tracking_app && git pull; fi`,
          `sudo chown -R ubuntu:ubuntu /home/ubuntu/${directory}`,
        ],
      },
    });

    await ssm.send(cloneCmd);
    console.log("Repo cloned successfully.");

    res.status(200).json({
      message: "Repo cloned successfully.",
    });
  } catch (error: any) {
    console.error(`Error starting instance ${req.params.instanceId}:`, error);
    res
      .status(500)
      .json({ error: "Failed to start instance:", ErrorDetails: error });
  }
});

export default router;

// git clone git@github.com:itobuztech/delivery_tracking_app.git
